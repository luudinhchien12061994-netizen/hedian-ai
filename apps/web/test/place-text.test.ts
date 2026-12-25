import { test } from "node:test";
import assert from "node:assert/strict";
import { inCity, splitDistrict } from "../src/features/places/placeText.ts";

test("splitDistrict reads the city and district from 高德 input-tip districts", () => {
  assert.deepEqual(splitDistrict("北京市朝阳区"), { city: "北京市", district: "朝阳区" });
  assert.deepEqual(splitDistrict("广东省深圳市南山区"), { city: "深圳市", district: "南山区" });
  assert.deepEqual(splitDistrict("新疆维吾尔自治区乌鲁木齐市天山区"), { city: "乌鲁木齐市", district: "天山区" });
  assert.deepEqual(splitDistrict("四川省阿坝藏族羌族自治州马尔康市"), { city: "阿坝藏族羌族自治州", district: "马尔康市" });
  assert.deepEqual(splitDistrict("上海市"), { city: "上海市" });
  assert.deepEqual(splitDistrict(""), {});
});

test("inCity keeps tips in the room city and accepts 市 or no 市", () => {
  assert.equal(inCity("北京市朝阳区", "北京市"), true);
  assert.equal(inCity("北京市朝阳区", "北京"), true);
  assert.equal(inCity("河北省廊坊市三河市", "北京市"), false);
  assert.equal(inCity("广东省深圳市南山区", ""), true);
  assert.equal(inCity("广东省深圳市南山区", undefined), true);
});
