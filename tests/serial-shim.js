// Sirf test ke liye: FerretDB (MongoDB jaisa test server) mein findOneAndUpdate atomic nahi hota, asli MongoDB mein hota hai.
// TEST_SERIAL=1 ho to yeh calls ek ek karke bhejte hain. App khud isay kabhi load nahi karti.
const { Collection } = require('mongodb');
const real = Collection.prototype.findOneAndUpdate;
let tail = Promise.resolve();
Collection.prototype.findOneAndUpdate = function serial(...a) {
  const run = tail.then(() => real.apply(this, a));
  tail = run.catch(() => {});
  return run;
};
