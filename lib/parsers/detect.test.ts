import { describe, expect, it } from "vitest";
import { detectKind } from "./detect";

describe("detectKind", () => {
  it("detects AWS (legacy and CUR 2.0 headers)", () => {
    expect(detectKind("lineItem/UsageStartDate,lineItem/UnblendedCost,lineItem/ProductCode")).toBe("aws");
    expect(detectKind("line_item_usage_start_date,line_item_unblended_cost")).toBe("aws");
  });
  it("detects Azure from MeterCategory", () => {
    expect(detectKind("Date,MeterCategory,CostInBillingCurrency")).toBe("azure");
  });
  it("detects GCP (dotted and underscored headers)", () => {
    expect(detectKind("usage_start_time,cost,service.description,sku.description")).toBe("gcp");
    expect(detectKind("usage_start_time,cost,service_description,sku_description")).toBe("gcp");
  });
  it("detects the inventory snapshot", () => {
    expect(detectKind("provider,resource_id,resource_type,size")).toBe("inventory");
  });
  it("returns null for an unknown header", () => {
    expect(detectKind("foo,bar,baz")).toBeNull();
  });
});
