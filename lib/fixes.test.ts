import { describe, expect, it } from "vitest";
import { fixCommand } from "./fixes";
import type { Recommendation } from "./recommendations";

const rec = (r: Partial<Recommendation> & Pick<Recommendation, "provider" | "type" | "resourceId">): Recommendation => ({
  _id: "x",
  name: "res",
  team: "web",
  region: "r",
  size: "",
  vcpus: null,
  memoryGb: null,
  avgCpuPct: null,
  maxCpuPct: null,
  avgMemPct: null,
  action: "",
  targetSize: null,
  monthlyCost: 0,
  monthlySavings: 0,
  billedDays: 0,
  ...r,
});

describe("fixCommand on AWS", () => {
  it("stops an idle instance", () => {
    expect(fixCommand(rec({ provider: "aws", type: "idle-vm", resourceId: "i-123" }))).toBe("aws ec2 stop-instances --instance-ids i-123");
  });
  it("snapshots, then deletes an unattached volume", () => {
    const cmd = fixCommand(rec({ provider: "aws", type: "unattached-disk", resourceId: "vol-9", name: "old-data" }));
    expect(cmd.split("\n")).toEqual([
      'aws ec2 create-snapshot --volume-id vol-9 --description "old-data before delete"',
      "aws ec2 delete-volume --volume-id vol-9",
    ]);
  });
  it("stops, resizes and starts an oversized instance", () => {
    const lines = fixCommand(rec({ provider: "aws", type: "oversized", resourceId: "i-7", targetSize: "m5.large" })).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("aws ec2 stop-instances --instance-ids i-7");
    expect(lines[2]).toContain('\\"Value\\": \\"m5.large\\"');
    expect(lines[3]).toBe("aws ec2 start-instances --instance-ids i-7");
  });
});

describe("fixCommand on Google Cloud", () => {
  const vm = "projects/acme-prod/zones/us-central1-a/instances/web-1";
  it("parses project, zone and name from the resource path", () => {
    expect(fixCommand(rec({ provider: "gcp", type: "idle-vm", resourceId: vm }))).toBe(
      "gcloud compute instances stop web-1 --zone us-central1-a --project acme-prod",
    );
  });
  it("snapshots and deletes a disk", () => {
    const cmd = fixCommand(rec({ provider: "gcp", type: "unattached-disk", resourceId: "projects/p/zones/z/disks/d1" }));
    expect(cmd).toContain("gcloud compute snapshots create d1-final --source-disk d1 --source-disk-zone z --project p");
    expect(cmd).toContain("gcloud compute disks delete d1 --zone z --project p");
  });
  it("changes the machine type", () => {
    expect(fixCommand(rec({ provider: "gcp", type: "oversized", resourceId: vm, targetSize: "n2-standard-4" }))).toContain(
      "set-machine-type web-1 --machine-type n2-standard-4",
    );
  });
  it("uses placeholders when the path isn't a full resource path", () => {
    expect(fixCommand(rec({ provider: "gcp", type: "idle-vm", resourceId: "web-2", name: "web-2" }))).toBe(
      "gcloud compute instances stop web-2 --zone <zone> --project <project>",
    );
  });
});

describe("fixCommand on Azure", () => {
  const disk = "/subscriptions/s/resourcegroups/rg-data/providers/microsoft.compute/disks/d1";
  it("deallocates an idle VM", () => {
    expect(fixCommand(rec({ provider: "azure", type: "idle-vm", resourceId: "/vm/id" }))).toBe("az vm deallocate --ids /vm/id");
  });
  it("snapshots a disk into its resource group, then deletes it", () => {
    const cmd = fixCommand(rec({ provider: "azure", type: "unattached-disk", resourceId: disk, name: "d1" }));
    expect(cmd).toBe(`az snapshot create -g rg-data -n d1-final --source ${disk}\naz disk delete --ids ${disk} --yes`);
  });
  it("falls back to a placeholder resource group", () => {
    expect(fixCommand(rec({ provider: "azure", type: "unattached-disk", resourceId: "d2", name: "d2" }))).toContain("-g <resource-group>");
  });
  it("resizes an oversized VM", () => {
    expect(fixCommand(rec({ provider: "azure", type: "oversized", resourceId: "/vm/id", targetSize: "Standard_D2s_v5" }))).toBe(
      "az vm resize --ids /vm/id --size Standard_D2s_v5",
    );
  });
});
