const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = 8001;

const projectDir = path.join(__dirname, "..");
const frontendDir = path.join(projectDir, "frontend");
const dataFile = path.join(projectDir, "database", "data.json");

app.use(express.json());
app.use(function (req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.static(frontendDir));

function readData() {
  const text = fs.readFileSync(dataFile, "utf8");
  return JSON.parse(text);
}

function saveData(data) {
  fs.writeFileSync(dataFile, JSON.stringify(data, null, 2), "utf8");
}

function getNextId(list) {
  let maxId = 0;
  for (const item of list) {
    if (item.id > maxId) {
      maxId = item.id;
    }
  }
  return maxId + 1;
}

function getDateText() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

function findItem(data, id) {
  return data.items.find(function (item) {
    return Number(item.id) === Number(id);
  });
}

function getAvailable(item) {
  return Number(item.quantity) - Number(item.reserved);
}

function addOperation(data, type, productId, quantity, from, to, comment) {
  data.operations.push({
    id: getNextId(data.operations),
    date: getDateText(),
    type: type,
    productId: Number(productId),
    quantity: Number(quantity),
    from: from || "",
    to: to || "",
    comment: comment || ""
  });
}

app.get("/api/data", function (req, res) {
  res.json(readData());
});

app.post("/api/products", function (req, res) {
  const data = readData();
  const body = req.body;

  if (!body.sku || !body.name || !body.category || !body.unit) {
    res.status(400).json({ message: "Заполните основные поля товара" });
    return;
  }

  const item = {
    id: getNextId(data.items),
    sku: body.sku,
    name: body.name,
    category: body.category,
    unit: body.unit,
    quantity: Number(body.quantity || 0),
    reserved: 0,
    minStock: Number(body.min_stock || 0),
    batch: "NEW",
    location: "Не указано",
    expires: "",
    status: body.status || "active"
  };

  data.items.push(item);
  saveData(data);
  res.json({ message: "Товар добавлен", item: item });
});

app.put("/api/products/:id", function (req, res) {
  const data = readData();
  const item = findItem(data, req.params.id);

  if (!item) {
    res.status(404).json({ message: "Товар не найден" });
    return;
  }

  item.sku = req.body.sku;
  item.name = req.body.name;
  item.category = req.body.category;
  item.unit = req.body.unit;
  item.quantity = Number(req.body.quantity || 0);
  item.minStock = Number(req.body.min_stock || 0);
  item.status = req.body.status;

  saveData(data);
  res.json({ message: "Товар обновлен", item: item });
});

app.post("/api/operations", function (req, res) {
  const data = readData();
  const body = req.body;
  const quantity = Number(body.quantity);
  const productId = body.type === "receive" ? body.product_id : body.batch_id;
  const item = findItem(data, productId);

  if (!item || quantity <= 0) {
    res.status(400).json({ message: "Проверьте товар и количество" });
    return;
  }

  if (body.type === "receive") {
    item.quantity += quantity;
    item.batch = body.batch_number || item.batch;
    item.location = body.location || item.location;
    item.expires = body.expires_at || item.expires;
    addOperation(data, "receive", item.id, quantity, "", item.location, body.comment);
  }

  if (body.type === "move") {
    if (getAvailable(item) < quantity) {
      res.status(400).json({ message: "Недостаточно доступного остатка" });
      return;
    }
    const oldLocation = item.location;
    item.location = body.to_location || item.location;
    addOperation(data, "move", item.id, quantity, oldLocation, item.location, body.comment);
  }

  if (body.type === "write_off") {
    if (getAvailable(item) < quantity) {
      res.status(400).json({ message: "Нельзя списать больше доступного остатка" });
      return;
    }
    item.quantity -= quantity;
    addOperation(data, "write_off", item.id, quantity, item.location, "", body.comment);
  }

  if (body.type === "inventory") {
    if (quantity < item.reserved) {
      res.status(400).json({ message: "Фактический остаток меньше резерва" });
      return;
    }
    item.quantity = quantity;
    addOperation(data, "inventory", item.id, quantity, item.location, item.location, body.comment || "Инвентаризация");
  }

  saveData(data);
  res.json({ message: "Операция сохранена" });
});

app.post("/api/reservations", function (req, res) {
  const data = readData();
  const item = findItem(data, req.body.batch_id);
  const quantity = Number(req.body.quantity);
  const customer = req.body.customer;

  if (!item || quantity <= 0 || !customer) {
    res.status(400).json({ message: "Заполните данные резерва" });
    return;
  }

  if (getAvailable(item) < quantity) {
    res.status(400).json({ message: "Недостаточно доступного остатка" });
    return;
  }

  item.reserved += quantity;
  data.reservations.push({
    id: getNextId(data.reservations),
    date: getDateText(),
    productId: item.id,
    quantity: quantity,
    customer: customer,
    status: "active"
  });

  addOperation(data, "reserve", item.id, quantity, item.location, "", customer);
  saveData(data);
  res.json({ message: "Резерв создан" });
});

app.patch("/api/reservations/:id", function (req, res) {
  const data = readData();
  const reservation = data.reservations.find(function (item) {
    return Number(item.id) === Number(req.params.id);
  });

  if (!reservation || reservation.status !== "active") {
    res.status(404).json({ message: "Активный резерв не найден" });
    return;
  }

  const item = findItem(data, reservation.productId);
  item.reserved -= reservation.quantity;
  reservation.status = "closed";

  addOperation(data, "release", item.id, reservation.quantity, item.location, "", "Снятие резерва");
  saveData(data);
  res.json({ message: "Резерв снят" });
});

app.listen(PORT, function () {
  console.log(`Сервер запущен: http://127.0.0.1:${PORT}`);
});
