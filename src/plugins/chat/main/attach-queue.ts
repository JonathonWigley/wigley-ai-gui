export interface AttachQueue {
  add<T>(rowId: string, attach: () => Promise<T>): Promise<T>;
}

interface Waiting {
  rowId: string;
  run(): Promise<void>;
}

export function createAttachQueue(
  rankOf: (rowId: string) => number,
): AttachQueue {
  const waiting: Waiting[] = [];
  let isBusy = false;

  function pick(): void {
    const ranks = waiting.map(({ rowId }) => rankOf(rowId));
    const [next] = waiting.splice(ranks.indexOf(Math.min(...ranks)), 1);
    if (next === undefined) {
      isBusy = false;
      return;
    }
    void next.run().then(pick);
  }

  return {
    add<T>(rowId: string, attach: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        waiting.push({
          rowId,
          run: () =>
            new Promise<T>((settle) => settle(attach())).then(resolve, reject),
        });
        if (!isBusy) {
          isBusy = true;
          queueMicrotask(pick);
        }
      });
    },
  };
}
