"use strict";

importScripts("engine.js" + self.location.search, "batch.js" + self.location.search);
self.onmessage = event => {
  const { stocks, pieces, options } = event.data;
  try {
    const result = self.OffcutBatch.optimize(stocks, pieces, options, (completed, total) => {
      self.postMessage({ completed, total });
    });
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message || "Could not compare these sheets." });
  }
};
