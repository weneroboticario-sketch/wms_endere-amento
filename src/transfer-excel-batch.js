// Combines preview results without mixing orders, even when files have the same route.
// No database writes; each file remains a distinct transfer group.
export function combineTransferExcelPreviews(fileResults) {
  const groups = [];
  const items = [];
  const errors = [];
  const firstOrder = new Map();
  const files = [];
  const pushError = message => { if (!errors.includes(message)) errors.push(message); };
  let filteredOutGroups = 0;

  for (const [fileIndex, entry] of (fileResults || []).entries()) {
    const fileName = String(entry?.fileName || 'Arquivo ' + (fileIndex + 1));
    const parsed = entry?.parsed || {};
    const fileGroups = Array.isArray(parsed.groups) ? parsed.groups : [];
    const fileItems = Array.isArray(parsed.items) ? parsed.items : [];
    const fileErrors = Array.isArray(parsed.errors) ? parsed.errors : [];
    files.push({ fileName, groupCount: fileGroups.length, itemCount: fileItems.length, errorCount: fileErrors.length });
    filteredOutGroups += Number(parsed.filteredOutGroups || 0);
    fileErrors.forEach(error => pushError(fileName + ': ' + String(error)));

    // Existing transfer preview groups can reuse "grp-0" within each file.
    // Give every group a unique stable ID so responsible selection/toggle works.
    fileGroups.forEach((group, groupIndex) => {
      const current = { ...group,
        id: 'grp-' + fileIndex + '-' + groupIndex,
        fileName,
        errors: [...(group.errors || [])],
        warnings: [...(group.warnings || [])]
      };
      const order = String(current.orderCode || '').trim().toUpperCase();
      if (order) {
        const seen = firstOrder.get(order);
        if (seen && seen.fileIndex !== fileIndex) {
          const message = 'Pedido ' + order + ' repetido em ' + seen.fileName + ' e ' + fileName + '. Remova um dos arquivos para evitar transferência duplicada.';
          if (!current.errors.includes(message)) current.errors.push(message);
          if (!seen.group.errors.includes(message)) seen.group.errors.push(message);
          pushError(message);
        } else if (!seen) firstOrder.set(order, { fileIndex, fileName, group: current });
      }
      groups.push(current);
    });
    items.push(...fileItems);
  }

  return { groups, items, errors, filteredOutGroups,
    fileName: files.map(file => file.fileName).join(' | '),
    fileCount: files.length, files };
}
