/** A margin % from the reports (one decimal, null without a price or revenue): "16.7%" or "-". */
export const formatMargin = (margin) => (margin === null ? '-' : `${margin}%`);
