import type TableConstructor from 'cli-table3';
import { requireModule } from '../lib/require-module.js';

let TableClass: TableConstructor | undefined;

export function newTable(
  options?: ConstructorParameters<TableConstructor>[0],
): InstanceType<TableConstructor> {
  TableClass ??= requireModule('cli-table3');
  return new TableClass(options);
}
