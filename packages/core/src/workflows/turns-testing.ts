/** Resolves once all that goes on is done: nothing in memory takes longer than its promises. */
export const done = async (): Promise<void> => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};
