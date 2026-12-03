import { createRequire } from 'node:module';
import type TableConstructor from 'cli-table3';

const require = createRequire(import.meta.url);

let TableClass: TableConstructor | undefined;

export function newTable(
  options?: ConstructorParameters<TableConstructor>[0],
): InstanceType<TableConstructor> {
  // eslint-disable-next-line local/no-type-assertion -- a lazy require is untyped; it loads the cli-table3 package whose types are imported above.
  TableClass ??= require('cli-table3') as TableConstructor;
  return new TableClass(options);
}
