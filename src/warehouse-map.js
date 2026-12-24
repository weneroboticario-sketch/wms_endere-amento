export function buildWarehouseMap(template, bindings, parse, bindingCode, productName) {
  const positions = new Map();
  function position(code) {
    const parsed = parse(code);
    if (!parsed.valid) return null;
    if (!positions.has(parsed.code)) positions.set(parsed.code, {...parsed, products: new Map()});
    return positions.get(parsed.code);
  }
  for (const row of template) position(row.locationCode);
  for (const binding of bindings) {
    const slot = position(bindingCode(binding));
    if (slot && binding.sku) slot.products.set(binding.sku, productName(binding.sku) || binding.productName || "");
  }
  return [...positions.values()].sort((a, b) => a.rua - b.rua || a.rack - b.rack || a.linha - b.linha ||
    a.letra.length - b.letra.length || a.letra.localeCompare(b.letra, "pt-BR"));
}

export function renderWarehouseMap(root, positions, {warehouse, consult, history}) {
  const make = (tag, value = "", css = "") => {
    const element = document.createElement(tag);
    element.textContent = value;
    element.className = css;
    return element;
  };
  const button = (label, action, css = "secondary-button") => {
    const element = make("button", label, css);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  };
  const select = (label, options) => {
    const control = make("select");
    control.setAttribute("aria-label", label);
    for (const [value, caption] of options) {
      const option = make("option", caption);
      option.value = value;
      control.append(option);
    }
    return control;
  };
  const search = make("input");
  search.type = "search";
  search.placeholder = "Endereço, SKU ou produto";
  search.setAttribute("aria-label", search.placeholder);
  const folding = (value) => String(value).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
  const values = (field) => [...new Set(positions.map(position => position[field]))].sort((a, b) => a - b);
  const street = select("Rua", [["", "Todas as ruas"], ...values("rua").map(n => [n, "Rua " + n])]);
  const level = select("Linha", [["", "Todas as linhas"], ...values("linha").map(n => [n, "Linha " + n])]);
  const status = select("Vínculo", [["", "Todos os vínculos"], ["bound", "Com SKU vinculado"], ["unbound", "Sem SKU vinculado"]]);
  const controls = make("div", "", "warehouse-map-controls");
  controls.append(search, street, level, status);
  const metrics = make("p", "", "warehouse-map-metrics");
  metrics.setAttribute("role", "status");
  const viewport = make("div", "", "warehouse-map-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "Área rolável do mapa");
  const surface = make("div", "", "warehouse-map-surface");
  viewport.append(surface);
  const zoomLabel = make("output", "100%");
  let zoom = 100;
  let elevation = false;
  let rackFilter = null;
  let timer;
  function adjustZoom(value) {
    zoom = Math.min(250, Math.max(50, value));
    surface.style.zoom = zoom / 100;
    zoomLabel.textContent = zoom + "%";
  }
  const view = button("Visão frontal", () => {
    elevation = !elevation;
    rackFilter = null;
    draw();
  });
  const toolbar = make("div", "", "warehouse-map-toolbar");
  toolbar.append(view, button("Zoom −", () => adjustZoom(zoom - 25)), zoomLabel,
    button("Zoom +", () => adjustZoom(zoom + 25)), button("Ajustar", () => {
      adjustZoom(100);
      viewport.scrollTo(0, 0);
    }));
  let drag;
  viewport.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.target.closest("button")) return;
    drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  viewport.addEventListener("pointermove", event => {
    if (drag) viewport.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
  });
  viewport.addEventListener("lostpointercapture", () => { drag = null; });
  viewport.addEventListener("wheel", event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const bounds = viewport.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const oldZoom = zoom;
    const left = viewport.scrollLeft;
    const top = viewport.scrollTop;
    adjustZoom(zoom - Math.sign(event.deltaY) * 25);
    viewport.scrollTo((left + x) * zoom / oldZoom - x, (top + y) * zoom / oldZoom - y);
  }, {passive: false});
  const tooltip = make("div", "", "warehouse-map-tooltip");
  tooltip.hidden = true;
  tooltip.setAttribute("role", "tooltip");
  const dialog = make("dialog", "", "warehouse-map-dialog");
  dialog.setAttribute("aria-label", "Detalhes da posição");
  function detail(slot) {
    tooltip.hidden = true;
    const products = make("ul");
    for (const [sku, name] of slot.products) products.append(make("li", name ? sku + " — " + name : sku));
    const recent = history(slot.code);
    const events = make("ul");
    for (const item of recent) {
      const when = item.datetime ? new Date(item.datetime).toLocaleString("pt-BR") : "";
      events.append(make("li", [when, item.action, item.sku].filter(Boolean).join(" · ")));
    }
    dialog.replaceChildren(make("h3", slot.code), make("p", "Rua " + slot.rua + " · Rack " + slot.rack + " · Linha " + slot.linha + " · Coluna " + slot.letra),
      make("h4", "Produtos vinculados"), slot.products.size ? products : make("p", "Sem SKU vinculado no cadastro carregado."),
      make("h4", "Histórico de endereçamento"), recent.length ? events : make("p", "Sem registros no histórico carregado."),
      button("Consultar prateleira", () => { dialog.close(); consult(slot.code); }, "primary-button"),
      button("Fechar", () => dialog.close()));
    dialog.showModal();
  }
  function draw(centerMatch = false) {
    tooltip.hidden = true;
    view.textContent = elevation ? "Voltar à planta" : "Visão frontal";
    const needle = folding(search.value.trim());
    const groups = new Map();
    let total = 0;
    let bound = 0;
    let firstMatch;
    for (const slot of positions) {
      if (street.value && Number(street.value) !== slot.rua ||
          level.value && Number(level.value) !== slot.linha ||
          rackFilter !== null && rackFilter !== slot.rack) continue;
      if (status.value && (status.value === "bound") !== Boolean(slot.products.size)) continue;
      if (needle && !folding(slot.code).includes(needle) &&
          ![...slot.products].some(([sku, name]) => folding(sku + " " + name).includes(needle))) continue;
      total++;
      if (slot.products.size) bound++;
      if (!groups.has(slot.rua)) groups.set(slot.rua, new Map());
      const racks = groups.get(slot.rua);
      if (!racks.has(slot.rack)) racks.set(slot.rack, new Map());
      const lines = racks.get(slot.rack);
      if (!lines.has(slot.linha)) lines.set(slot.linha, []);
      lines.get(slot.linha).push(slot);
    }
    metrics.textContent = total + " posições · " + bound + " com vínculo · " + (total - bound) + " sem vínculo · " +
      (total ? Math.round(100 * bound / total) : 0) + "% com vínculo";
    const content = document.createDocumentFragment();
    if (!total) content.append(make("p", "Nenhuma posição encontrada para os filtros atuais."));
    for (const [number, racks] of groups) {
      const section = make("section", "", "warehouse-map-street");
      const rackList = make("div", "", "warehouse-map-racks");
      section.append(button("Rua " + number, () => {
        street.value = number;
        rackFilter = null;
        elevation = true;
        draw();
      }), rackList);
      for (const [rack, lines] of racks) {
        const card = make("section", "", "warehouse-map-rack");
        card.append(button("Rack " + rack, () => {
          street.value = number;
          rackFilter = rackFilter === rack ? null : rack;
          elevation = true;
          draw();
        }));
        const orderedLines = [...lines];
        if (elevation) orderedLines.reverse();
        for (const [line, slots] of orderedLines) {
          const row = make("div", "", "warehouse-map-line");
          row.append(make("small", "L" + line));
          for (const slot of slots) {
            const caption = slot.code + (slot.products.size ? " · " + [...slot.products.keys()].join(", ") : " · Sem SKU vinculado");
            const cell = button(slot.letra, () => detail(slot), "warehouse-map-cell " +
              (slot.products.size ? "is-bound" : "is-unbound") + (needle ? " is-match" : ""));
            cell.setAttribute("aria-label", caption);
            cell.addEventListener("pointerenter", () => {
              const names = [...slot.products].map(([sku, name]) => name ? sku + " — " + name : sku);
              tooltip.textContent = [slot.code, ...names.slice(0, 4)].join(" · ");
              tooltip.hidden = false;
            });
            cell.addEventListener("pointerleave", () => { tooltip.hidden = true; });
            row.append(cell);
            firstMatch ||= cell;
          }
          card.append(row);
        }
        rackList.append(card);
      }
      content.append(section);
    }
    surface.replaceChildren(content);
    if (needle && centerMatch) firstMatch?.scrollIntoView({block: "nearest", inline: "center"});
  }
  for (const filter of [street, level, status]) filter.addEventListener("change", () => {
    rackFilter = null;
    draw();
  });
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (surface.isConnected) draw(true); }, 200);
  });
  root.replaceChildren(make("h3", "Mapa de Endereçamento · " + warehouse),
    make("p", "Verde: com SKU vinculado · Cinza: sem vínculo no cadastro carregado", "warehouse-map-legend"),
    controls, toolbar, metrics, viewport, tooltip, dialog);
  draw();
}
