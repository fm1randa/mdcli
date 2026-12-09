/**
 * How a write reports what it saved, settled before the write. `--json` prints the result as it
 * comes and reads nothing; the text report reads its currency symbol now, so a read that fails stops
 * the run before anything is saved, instead of failing a run that already saved (a retry would then
 * write twice).
 */
export async function prepareWriteReport<T>(
  json: boolean | undefined,
  loadSymbol: () => Promise<string>,
  print: (result: T, symbol: string) => void,
  toJson: (result: T) => unknown = (result) => result,
): Promise<(result: T) => void> {
  if (json) {
    return (result) => {
      console.log(JSON.stringify(toJson(result), null, 2));
    };
  }
  const symbol = await loadSymbol();
  return (result) => {
    print(result, symbol);
  };
}
