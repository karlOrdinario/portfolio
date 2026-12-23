// What a price increase gains on the volume that stays, against what it loses with the volume that leaves.
// All inputs are whole numbers: price and margin in percent of today's price, lost in percent of volume.

const FULL_TILT = 5;
const LEAST_TILT = 0.8;

const WORDS = new Map([
  [1, { verdict: 'It pays here.', heavier: 'The left side is heavier.' }],
  [0, { verdict: 'It breaks even here.', heavier: 'Both sides weigh the same.' }],
  [-1, { verdict: 'It does not pay here.', heavier: 'The right side is heavier.' }],
]);

const percent = (tenths) => `${(tenths / 10).toFixed(1)}%`;

function describeChange(sign, tenths) {
  if (sign === 0) return 'stays the same';
  const direction = sign > 0 ? 'rises' : 'falls';
  return tenths === 0 ? `barely ${direction}` : `${direction} ${percent(Math.abs(tenths))}`;
}

// One decimal, or two where one would look like a whole percent that the reader can set but is not quite it.
function describeBreakEven(price, margin) {
  const share = (price * 100) / (price + margin);
  const tenths = Math.round(share * 10);
  const looksWhole = tenths % 10 === 0 && !Number.isInteger(share);
  return looksWhole ? `${share.toFixed(2)}%` : percent(tenths);
}

// A plank tips as soon as one side is heavier, so every difference gets a tilt the eye can see.
// Degrees, positive when the left end goes down.
function tiltFor(sign, gain, loss) {
  if (sign === 0) return 0;
  const imbalance = Math.abs(gain - loss) / (gain + loss);
  return sign * (LEAST_TILT + (FULL_TILT - LEAST_TILT) * Math.tanh(2.2 * imbalance));
}

export function weigh({ price, lost, margin }) {
  const stays = 100 - lost;
  const gain = price * stays;
  const loss = margin * lost;
  const sign = Math.sign(gain - loss);
  const { verdict, heavier } = WORDS.get(sign);

  // The change comes from the rounded gain, so the three figures on the page always add up.
  const gainedTenths = Math.round((gain * 10) / margin);
  const change = describeChange(sign, gainedTenths - lost * 10);
  const breakEven = describeBreakEven(price, margin);

  return {
    tilt: tiltFor(sign, gain, loss),
    gained: `+${percent(gainedTenths)}`,
    lost: lost === 0 ? percent(0) : `−${percent(lost * 10)}`,
    verdict,
    detail: `Profit before fixed costs ${change}. It stops paying once more than ${breakEven} of volume is lost.`,
    gainLine: `Gained: ${price}% more on ${stays}% of volume`,
    lossLine: `Lost: the ${margin}% margin on ${lost}% of volume`,
    formula: `${price} ÷ (${price} + ${margin}) = ${breakEven}`,
    picture: `A plank on a wedge. On the left, what a ${price}% price increase gains from the ${stays}% of `
      + `volume that stays. On the right, what is lost with the ${lost}% that leaves. ${heavier}`,
  };
}

// Sizes in scene units. Both pieces share one scale, one depth and one distance from the pivot,
// so their volumes are their weights and the plank is level exactly at break-even.
export const WIDE = {
  point: 0.04,
  arm: 3.1,
  depth: 1.05,
  plank: { length: 12, width: 1.3, thickness: 0.14 },
  wedge: { width: 0.84, depth: 0.8, height: 0.78 },
  span: 14.4,
  above: 2.9,
  below: 1.2,
  pitch: 11,
};

export const NARROW = {
  point: 0.045,
  arm: 2.3,
  depth: 1.4,
  plank: { length: 9.3, width: 1.7, thickness: 0.17 },
  wedge: { width: 0.92, depth: 1, height: 0.8 },
  span: 10,
  above: 3.15,
  below: 1.25,
  pitch: 15,
};
