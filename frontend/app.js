let data = {
  items: [],
  operations: [],
  reservations: []
};

const operationNames = {
  receive: "Приемка",
  move: "Перемещение",
  write_off: "Списание",
  inventory: "Инвентаризация",
  reserve: "Резерв",
  release: "Снятие резерва"
};

async function api(url, method, body) {
  const options = {
    method: method || "GET",
    headers: {
      "Content-Type": "application/json"
    }
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.message || "Ошибка запроса");
  }

  return result;
}

async function loadData() {
  data = await api("/api/data");
  renderAll();
}

function findItem(id) {
  return data.items.find(function (item) {
    return Number(item.id) === Number(id);
  });
}

function getAvailable(item) {
  return Number(item.quantity) - Number(item.reserved);
}

function showMessage(text, isError) {
  const toast = document.querySelector("#toast");
  toast.textContent = text;
  toast.classList.toggle("error", isError === true);
  toast.classList.remove("hidden");

  setTimeout(function () {
    toast.classList.add("hidden");
  }, 3000);
}

function numberText(value) {
  const number = Number(value || 0);
  if (Number.isInteger(number)) {
    return String(number);
  }
  return number.toFixed(2);
}

function emptyRow(count, text) {
  return `<tr><td class="empty-state" colspan="${count}">${text || "Нет данных"}</td></tr>`;
}

function productStatusText(status) {
  return status === "active" ? "Активен" : "Архив";
}

function stockColor(item) {
  if (Number(item.quantity) <= Number(item.minStock)) {
    return "accent";
  }
  return "info";
}

function renderAll() {
  document.querySelector("#syncStatus").textContent = "API подключен";
  renderDashboard();
  renderProducts();
  renderSelects();
  renderOperations();
  renderReservations();
  renderReports();
}

function renderDashboard() {
  const activeItems = data.items.filter(function (item) {
    return item.status === "active";
  });

  let total = 0;
  let reserved = 0;
  for (const item of activeItems) {
    total += Number(item.quantity);
    reserved += Number(item.reserved);
  }

  const lowStock = activeItems.filter(function (item) {
    return Number(item.quantity) <= Number(item.minStock);
  });
  const expiring = getExpiringItems();

  const stats = [
    ["Товаров", activeItems.length],
    ["Всего на складе", numberText(total)],
    ["В резерве", numberText(reserved)],
    ["Ниже минимума", lowStock.length],
    ["Срок до 30 дней", expiring.length]
  ];

  document.querySelector("#dashboardStats").innerHTML = stats.map(function (stat) {
    return `
      <article class="stat-card">
        <p class="stat-label">${stat[0]}</p>
        <div class="stat-value">${stat[1]}</div>
      </article>
    `;
  }).join("");

  document.querySelector("#lowStockTable").innerHTML = lowStock.length
    ? lowStock.map(function (item) {
      return `
        <tr>
          <td>${item.sku}</td>
          <td>${item.name}</td>
          <td class="number-cell accent">${numberText(item.quantity)} ${item.unit}</td>
          <td class="number-cell">${numberText(item.minStock)} ${item.unit}</td>
        </tr>
      `;
    }).join("")
    : emptyRow(4, "Все остатки выше минимума");

  document.querySelector("#expiryTable").innerHTML = expiring.length
    ? expiring.map(function (item) {
      return `
        <tr>
          <td>${item.batch}</td>
          <td>${item.name}</td>
          <td>${item.expires}</td>
          <td class="number-cell accent">${item.daysLeft}</td>
        </tr>
      `;
    }).join("")
    : emptyRow(4, "Нет партий с близким сроком");

  document.querySelector("#recentOperationsTable").innerHTML = renderOperationRows(data.operations.slice(-8).reverse(), 5);
}

function renderProducts() {
  const search = document.querySelector("#productSearch").value.toLowerCase();
  const status = document.querySelector("#productStatus").value;

  const items = data.items.filter(function (item) {
    const byStatus = status === "all" || item.status === status;
    const bySearch =
      item.sku.toLowerCase().includes(search) ||
      item.name.toLowerCase().includes(search) ||
      item.category.toLowerCase().includes(search);
    return byStatus && bySearch;
  });

  document.querySelector("#productsTable").innerHTML = items.length
    ? items.map(function (item) {
      return `
        <tr>
          <td>${item.sku}</td>
          <td>${item.name}</td>
          <td>${item.category}</td>
          <td class="number-cell ${stockColor(item)}">${numberText(item.quantity)} ${item.unit}</td>
          <td class="number-cell">${numberText(item.reserved)} ${item.unit}</td>
          <td><span class="tag">${productStatusText(item.status)}</span></td>
          <td><button class="row-button" type="button" onclick="editProduct(${item.id})">Изменить</button></td>
        </tr>
      `;
    }).join("")
    : emptyRow(7);
}

function renderSelects() {
  const activeItems = data.items.filter(function (item) {
    return item.status === "active";
  });

  const productOptions = activeItems.map(function (item) {
    return `<option value="${item.id}">${item.sku} - ${item.name}</option>`;
  }).join("");

  document.querySelector("#operationProduct").innerHTML = productOptions;
  document.querySelector("#reservationProduct").innerHTML = productOptions;
  renderBatchSelects();
}

function renderBatchSelects() {
  const operationProductId = document.querySelector("#operationProduct").value;
  const reservationProductId = document.querySelector("#reservationProduct").value;

  const operationItems = data.items.filter(function (item) {
    return Number(item.id) === Number(operationProductId);
  });

  const reservationItems = data.items.filter(function (item) {
    return Number(item.id) === Number(reservationProductId) && getAvailable(item) > 0;
  });

  document.querySelector("#operationBatch").innerHTML = operationItems.map(batchOption).join("");
  document.querySelector("#reservationBatch").innerHTML = reservationItems.map(batchOption).join("");
}

function batchOption(item) {
  return `<option value="${item.id}">${item.batch} / ${item.location} / доступно ${numberText(getAvailable(item))}</option>`;
}

async function saveProduct(event) {
  event.preventDefault();

  const form = event.target;
  const body = {
    sku: form.sku.value.trim(),
    name: form.name.value.trim(),
    category: form.category.value.trim(),
    unit: form.unit.value.trim(),
    quantity: form.quantity.value,
    min_stock: form.min_stock.value,
    status: form.status.value
  };

  try {
    if (form.id.value) {
      await api(`/api/products/${form.id.value}`, "PUT", body);
    } else {
      await api("/api/products", "POST", body);
    }
    resetProductForm();
    await loadData();
    showMessage("Товар сохранен");
  } catch (error) {
    showMessage(error.message, true);
  }
}

function editProduct(id) {
  const item = findItem(id);
  const form = document.querySelector("#productForm");

  form.id.value = item.id;
  form.sku.value = item.sku;
  form.name.value = item.name;
  form.category.value = item.category;
  form.unit.value = item.unit;
  form.quantity.value = item.quantity;
  form.min_stock.value = item.minStock;
  form.status.value = item.status;

  document.querySelector("#productFormTitle").textContent = "Редактирование товара";
  document.querySelector("#cancelProductEdit").classList.remove("hidden");
}

function resetProductForm() {
  const form = document.querySelector("#productForm");
  form.reset();
  form.id.value = "";
  form.unit.value = "шт";
  form.quantity.value = 0;
  form.min_stock.value = 0;
  form.status.value = "active";
  document.querySelector("#productFormTitle").textContent = "Новый товар";
  document.querySelector("#cancelProductEdit").classList.add("hidden");
}

async function saveOperation(event) {
  event.preventDefault();

  const form = event.target;
  const body = {
    type: form.type.value,
    product_id: form.product_id.value,
    batch_id: form.batch_id.value,
    batch_number: form.batch_number.value,
    location: form.location.value,
    expires_at: form.expires_at.value,
    to_location: form.to_location.value,
    quantity: form.quantity.value,
    comment: form.comment.value
  };

  try {
    await api("/api/operations", "POST", body);
    form.reset();
    updateOperationFields();
    await loadData();
    showMessage("Операция сохранена");
  } catch (error) {
    showMessage(error.message, true);
  }
}

function updateOperationFields() {
  const type = document.querySelector("#operationType").value;

  for (const element of document.querySelectorAll(".receive-only")) {
    element.classList.toggle("hidden", type !== "receive");
  }
  for (const element of document.querySelectorAll(".batch-dependent")) {
    element.classList.toggle("hidden", type === "receive");
  }
  for (const element of document.querySelectorAll(".move-only")) {
    element.classList.toggle("hidden", type !== "move");
  }
}

async function saveReservation(event) {
  event.preventDefault();

  const form = event.target;
  const body = {
    product_id: form.product_id.value,
    batch_id: form.batch_id.value,
    quantity: form.quantity.value,
    customer: form.customer.value.trim()
  };

  try {
    await api("/api/reservations", "POST", body);
    form.reset();
    await loadData();
    showMessage("Резерв создан");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function closeReservation(id) {
  try {
    await api(`/api/reservations/${id}`, "PATCH", {});
    await loadData();
    showMessage("Резерв снят");
  } catch (error) {
    showMessage(error.message, true);
  }
}

function renderOperations() {
  document.querySelector("#operationsTable").innerHTML = renderOperationRows(data.operations.slice().reverse(), 7);
}

function renderOperationRows(operations, columns) {
  if (!operations.length) {
    return emptyRow(columns);
  }

  return operations.map(function (operation) {
    const product = findItem(operation.productId) || {};
    const route = [operation.from, operation.to].filter(Boolean).join(" -> ");
    const batchCell = columns === 7 ? `<td>${product.batch || ""}</td>` : "";
    const routeCell = columns === 7 ? `<td>${route}</td>` : "";

    return `
      <tr>
        <td>${operation.date}</td>
        <td>${operationNames[operation.type]}</td>
        <td>${product.sku || ""} - ${product.name || ""}</td>
        ${batchCell}
        <td class="number-cell">${numberText(operation.quantity)}</td>
        ${routeCell}
        <td>${operation.comment || ""}</td>
      </tr>
    `;
  }).join("");
}

function renderReservations() {
  document.querySelector("#reservationsTable").innerHTML = data.reservations.length
    ? data.reservations.slice().reverse().map(function (reservation) {
      const product = findItem(reservation.productId) || {};
      const button = reservation.status === "active"
        ? `<button class="row-button" type="button" onclick="closeReservation(${reservation.id})">Снять</button>`
        : "";

      return `
        <tr>
          <td>${reservation.date}</td>
          <td>${product.sku || ""} - ${product.name || ""}</td>
          <td>${product.batch || ""} / ${product.location || ""}</td>
          <td class="number-cell">${numberText(reservation.quantity)}</td>
          <td>${reservation.customer}</td>
          <td><span class="tag">${reservation.status === "active" ? "Активен" : "Закрыт"}</span></td>
          <td>${button}</td>
        </tr>
      `;
    }).join("")
    : emptyRow(7);
}

function getExpiringItems() {
  const today = new Date();
  const result = [];

  for (const item of data.items) {
    if (!item.expires || item.status !== "active") {
      continue;
    }

    const expires = new Date(item.expires);
    const daysLeft = Math.ceil((expires - today) / (1000 * 60 * 60 * 24));

    if (daysLeft <= 30 && Number(item.quantity) > 0) {
      result.push({
        ...item,
        daysLeft: daysLeft
      });
    }
  }

  return result.sort(function (a, b) {
    return a.daysLeft - b.daysLeft;
  });
}

function renderReports() {
  const activeItems = data.items.filter(function (item) {
    return item.status === "active";
  });

  document.querySelector("#stockReportTable").innerHTML = activeItems.length
    ? activeItems.map(function (item) {
      return `
        <tr>
          <td>${item.sku}</td>
          <td>${item.name}</td>
          <td class="number-cell ${stockColor(item)}">${numberText(item.quantity)} ${item.unit}</td>
          <td class="number-cell">${numberText(getAvailable(item))} ${item.unit}</td>
          <td class="number-cell">${numberText(item.reserved)} ${item.unit}</td>
          <td class="number-cell">${numberText(item.minStock)} ${item.unit}</td>
        </tr>
      `;
    }).join("")
    : emptyRow(6);

  const expiring = getExpiringItems();
  document.querySelector("#expiryReportTable").innerHTML = expiring.length
    ? expiring.map(function (item) {
      return `
        <tr>
          <td>${item.batch}</td>
          <td>${item.name}</td>
          <td class="number-cell">${numberText(item.quantity)} ${item.unit}</td>
          <td class="number-cell accent">${item.daysLeft}</td>
        </tr>
      `;
    }).join("")
    : emptyRow(4);

  renderOperationReport();
}

function renderOperationReport() {
  const report = {};

  for (const operation of data.operations) {
    if (!report[operation.type]) {
      report[operation.type] = {
        count: 0,
        quantity: 0
      };
    }
    report[operation.type].count += 1;
    report[operation.type].quantity += Number(operation.quantity);
  }

  const rows = Object.keys(report).map(function (type) {
    return `
      <tr>
        <td>${operationNames[type]}</td>
        <td class="number-cell">${report[type].count}</td>
        <td class="number-cell">${numberText(report[type].quantity)}</td>
      </tr>
    `;
  }).join("");

  document.querySelector("#operationReportTable").innerHTML = rows || emptyRow(3);
}

function activateTab(tabName) {
  for (const button of document.querySelectorAll(".tab-button")) {
    button.classList.toggle("active", button.dataset.tab === tabName);
  }

  for (const page of document.querySelectorAll(".tab-page")) {
    page.classList.toggle("active", page.id === `tab-${tabName}`);
  }
}

function bindEvents() {
  for (const button of document.querySelectorAll(".tab-button")) {
    button.addEventListener("click", function () {
      activateTab(button.dataset.tab);
    });
  }

  document.querySelector("#refreshButton").addEventListener("click", function () {
    loadData();
    showMessage("Данные обновлены");
  });

  document.querySelector("#productForm").addEventListener("submit", saveProduct);
  document.querySelector("#cancelProductEdit").addEventListener("click", resetProductForm);
  document.querySelector("#productSearch").addEventListener("input", renderProducts);
  document.querySelector("#productStatus").addEventListener("change", renderProducts);
  document.querySelector("#operationForm").addEventListener("submit", saveOperation);
  document.querySelector("#operationType").addEventListener("change", updateOperationFields);
  document.querySelector("#operationProduct").addEventListener("change", renderBatchSelects);
  document.querySelector("#reservationProduct").addEventListener("change", renderBatchSelects);
  document.querySelector("#reservationForm").addEventListener("submit", saveReservation);
}

document.addEventListener("DOMContentLoaded", function () {
  bindEvents();
  updateOperationFields();
  loadData();
});
