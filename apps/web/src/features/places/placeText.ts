/** "北京市" and "北京" name the same city. */
export const cityKey = (c: string) => c.trim().replace(/市$/, "");

/** "广东省深圳市南山区" → { city: "深圳市", district: "南山区" }; "北京市朝阳区" → { city: "北京市", district: "朝阳区" }. */
export function splitDistrict(full: string): { city?: string; district?: string } {
  const m = full.match(/^(?:[^省市]+省|[^省市]+?自治区)?(.+?(?:市|自治州|地区|盟))(.*)$/);
  if (!m) return {};
  return { city: m[1], ...(m[2] ? { district: m[2] } : {}) };
}

/** Keep only tips inside the room's city so a pick can never break the same-city rule. */
export const inCity = (district: string, city?: string) => !city?.trim() || district.includes(cityKey(city));
