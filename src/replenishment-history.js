// Historico de reposicoes: uma consulta unica, mesmo apos futura compactacao.
const PAGE_SIZE = 40;
const FIELDS = [
  "request_id","warehouse_code","sku","product_name","source_status",
  "requested_qty","fulfilled_qty","requester_name","responsible_name",
  "requested_at","completed_at","record_source"
].join(",");

function escapeText(input) {
  return String(input ?? "").replace(/[&<>"']/g, character => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[character]);
}
function displayDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", {
    timeZone:"America/Cuiaba", dateStyle:"short", timeStyle:"short"
  });
}
function qty(value) {
  const number = Number(value);
  return Number.isFinite(number) ? new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(number) : "-";
}

export function createReplenishmentHistoryController({ root, client, warehouse, allowed }) {
  if (!root) throw new Error("Raiz do historico de reposicao indisponivel.");
  let scope = "", rows = [], total = 0, offset = 0, search = "", loaded = false, sequence = 0;

  root.innerHTML = [
    '<section class="panel task-replenishment-history">',
    '<h3>Histórico de reposições</h3>',
    '<p class="muted">Consulta única por SKU ou ID, incluindo pedidos antigos com histórico compacto.</p>',
    '<div class="button-row">',
    '<label>SKU ou ID <input data-replen-history-search type="search" maxlength="40" autocomplete="off" placeholder="Ex.: 01234"></label>',
    '<button class="secondary-button" data-replen-history-action="search" type="button">Buscar</button>',
    '<button class="secondary-button" data-replen-history-action="refresh" type="button">Atualizar</button>',
    '</div>',
    '<div data-replen-history-status role="status" aria-live="polite"></div>',
    '<div data-replen-history-rows class="transfer-board-list"></div>',
    '<div class="button-row">',
    '<button class="secondary-button" data-replen-history-action="previous" type="button">Anterior</button>',
    '<span data-replen-history-page></span>',
    '<button class="secondary-button" data-replen-history-action="next" type="button">Próxima</button>',
    '</div>',
    '</section>'
  ].join("");
  const $ = selector => root.querySelector(selector);
  const status = text => { $('[data-replen-history-status]').textContent = text || ""; };
  const page = $('[data-replen-history-page]');
  const prev = $('[data-replen-history-action="previous"]');
  const next = $('[data-replen-history-action="next"]');

  function render() {
    $('[data-replen-history-rows]').innerHTML = rows.length ? rows.map(row => [
      '<article class="transfer-board-card">',
      '<div class="transfer-board-top"><strong>SKU ',escapeText(row.sku || "-"),'</strong>',
      '<span class="status-badge">',escapeText(row.source_status || "CONCLUIDO"),'</span></div>',
      '<div class="transfer-board-title"><strong>',escapeText(row.product_name || "Produto não informado"),'</strong>',
      '<small>Pedido ',escapeText(row.request_id),'</small></div>',
      '<div class="transfer-board-meta">',
      '<span><small>Solicitado</small><strong>',qty(row.requested_qty),'</strong></span>',
      '<span><small>Atendido</small><strong>',qty(row.fulfilled_qty),'</strong></span>',
      '<span><small>Solicitante</small><strong>',escapeText(row.requester_name || "-"),'</strong></span>',
      '<span><small>Responsável</small><strong>',escapeText(row.responsible_name || "-"),'</strong></span>',
      '<span><small>Concluído</small><strong>',displayDate(row.completed_at),'</strong></span>',
      '</div></article>'
    ].join("")).join("") : '<p class="empty-state">Nenhuma reposição concluída encontrada.</p>';
    const from = total ? offset + 1 : 0, to = offset + rows.length;
    page.textContent = from + "–" + to + " de " + total;
    prev.disabled = offset === 0;
    next.disabled = offset + PAGE_SIZE >= total;
  }

  async function load() {
    if (!allowed() || root.hidden) return;
    const currentScope = warehouse();
    const token = ++sequence;
    status("Consultando histórico…");
    try {
      let query = client().from("wms_replenishment_history_unified")
        .select(FIELDS, { count:"exact" })
        .eq("warehouse_code",currentScope);
      if (search) query = query.or("sku.ilike.%" + search + "%,request_id.ilike.%" + search + "%");
      const result = await query.order("completed_at",{ascending:false})
        .range(offset,offset + PAGE_SIZE - 1);
      if (token !== sequence || currentScope !== warehouse() || !allowed() || root.hidden) return;
      if (result.error) throw result.error;
      rows = result.data || [];
      total = Number(result.count || 0);
      loaded = true;
      status("");
      render();
    } catch (error) {
      if (token !== sequence) return;
      rows = []; total = 0; loaded = false; render();
      status("Histórico indisponível. " + (error?.message || "Verifique a conexão."));
    }
  }

  root.addEventListener("click", event => {
    const action = event.target.closest("[data-replen-history-action]")?.dataset.replenHistoryAction;
    if (!action || !allowed()) return;
    if (action === "search" || action === "refresh") {
      if (action === "search") {
        const value = $('[data-replen-history-search]').value.trim();
        if (value && !/^[A-Za-z0-9_-]{1,40}$/.test(value)) {
          status("Use somente números, letras, hífen ou sublinhado na busca."); return;
        }
        search = value;
      }
      offset = 0; load(); return;
    }
    if (action === "previous" && offset > 0) { offset = Math.max(0, offset - PAGE_SIZE); load(); }
    if (action === "next" && offset + PAGE_SIZE < total) { offset += PAGE_SIZE; load(); }
  });
  $('[data-replen-history-search]').addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); $('[data-replen-history-action="search"]').click(); }
  });

  return {
    show() {
      if (!allowed()) { root.hidden = true; return; }
      const nextScope = warehouse();
      if (scope !== nextScope) {
        scope = nextScope; rows = []; total = 0; offset = 0; search = ""; loaded = false;
        $('[data-replen-history-search]').value = "";
      }
      root.hidden = false;
      if (!loaded) void load();
      else render();
    },
    hide() { root.hidden = true; ++sequence; },
    refresh() { if (!root.hidden) void load(); }
  };
}
