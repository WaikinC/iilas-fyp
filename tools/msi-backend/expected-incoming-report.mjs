// The MSI API keeps the report sources pinned by the local model runtimes.
// Match the persisted replenishment schema while retaining the published row keys.
export function applyExpectedIncomingReportMapping(resources) {
  const report = resources.expectedReplenishments;
  const columns = [...report.columns];
  const filters = {...report.filters};
  const aliases = {
    status: ['state', 'status'],
    supplierId: ['supplier.supplierId', 'supplierId'],
  };

  for (const [key, path] of Object.entries(aliases)) {
    const columnIndex = columns.findIndex(column => column.key === key);
    const filter = filters[key];
    if (columns[columnIndex]?.path !== key || filter?.path !== key) {
      throw Error('Unexpected expected incoming report schema.');
    }
    columns[columnIndex] = {...columns[columnIndex], path};
    filters[key] = {path, kind: filter.kind};
  }

  report.columns = columns;
  report.filters = filters;
}

