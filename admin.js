const $ = (id) => document.getElementById(id);
const api = "/api/orders";

function headers() {
  return { "x-admin-token": $("token").value, "Content-Type": "application/json" };
}

function cell(tr, text) {
  const td = document.createElement("td");
  td.textContent = text;
  tr.appendChild(td);
  return td;
}

async function load() {
  $("msg").textContent = "Loading...";
  const status = $("filter").value;
  const res = await fetch(api + (status ? `?status=${status}` : ""), { headers: headers() });
  if (!res.ok) {
    $("msg").textContent = res.status === 401 ? "Wrong password." : "Could not load orders.";
    return;
  }
  const orders = await res.json();
  $("msg").textContent = `${orders.length} order(s)`;
  const body = $("rows");
  body.innerHTML = "";
  for (const o of orders) {
    const tr = document.createElement("tr");
    cell(tr, o.id);
    cell(tr, new Date(o.created_at).toLocaleString());
    cell(tr, `${o.full_name}\n${o.phone}\n${o.email}\n${o.address}`).style.whiteSpace = "pre-line";
    cell(tr, o.items.map((i) => `${i.qty} x ${i.name}`).join("\n")).style.whiteSpace = "pre-line";
    cell(tr, o.total.toLocaleString("en-US"));
    cell(tr, o.transaction_id);
    cell(tr, o.status);
    const actions = document.createElement("td");
    for (const s of ["paid", "rejected", "delivered"]) {
      const b = document.createElement("button");
      b.textContent = s;
      b.addEventListener("click", () => setStatus(o.id, s));
      actions.appendChild(b);
    }
    tr.appendChild(actions);
    body.appendChild(tr);
  }
}

async function setStatus(id, status) {
  const res = await fetch(`${api}/${id}/status`, {
    method: "PATCH",
    headers: headers(),
    body: JSON.stringify({ status }),
  });
  if (res.ok) load();
  else $("msg").textContent = "Update failed.";
}

$("load").addEventListener("click", load);
$("filter").addEventListener("change", load);