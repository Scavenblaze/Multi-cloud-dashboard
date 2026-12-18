import type { Recommendation } from "./recommendations";

const gcpParts = (id: string) => {
  const m = /projects\/([^/]+)\/zones\/([^/]+)\/(?:instances|disks)\/([^/]+)$/.exec(id);
  return m ? { project: m[1], zone: m[2], name: m[3] } : null;
};
const azureGroup = (id: string) => /\/resourcegroups\/([^/]+)\//.exec(id)?.[1] ?? "<resource-group>";

/** The CLI commands that apply a recommendation, for the resource's own cloud. */
export function fixCommand(r: Recommendation): string {
  const id = r.resourceId;
  if (r.provider === "aws") {
    if (r.type === "idle-vm") return `aws ec2 stop-instances --instance-ids ${id}`;
    if (r.type === "unattached-disk")
      return `aws ec2 create-snapshot --volume-id ${id} --description "${r.name} before delete"\naws ec2 delete-volume --volume-id ${id}`;
    return [
      `aws ec2 stop-instances --instance-ids ${id}`,
      `aws ec2 wait instance-stopped --instance-ids ${id}`,
      `aws ec2 modify-instance-attribute --instance-id ${id} --instance-type "{\\"Value\\": \\"${r.targetSize}\\"}"`,
      `aws ec2 start-instances --instance-ids ${id}`,
    ].join("\n");
  }
  if (r.provider === "gcp") {
    const g = gcpParts(id) ?? { project: "<project>", zone: "<zone>", name: r.name };
    const at = `--zone ${g.zone} --project ${g.project}`;
    if (r.type === "idle-vm") return `gcloud compute instances stop ${g.name} ${at}`;
    if (r.type === "unattached-disk")
      return `gcloud compute snapshots create ${g.name}-final --source-disk ${g.name} --source-disk-zone ${g.zone} --project ${g.project}\ngcloud compute disks delete ${g.name} ${at}`;
    return [
      `gcloud compute instances stop ${g.name} ${at}`,
      `gcloud compute instances set-machine-type ${g.name} --machine-type ${r.targetSize} ${at}`,
      `gcloud compute instances start ${g.name} ${at}`,
    ].join("\n");
  }
  if (r.type === "idle-vm") return `az vm deallocate --ids ${id}`;
  if (r.type === "unattached-disk")
    return `az snapshot create -g ${azureGroup(id)} -n ${r.name}-final --source ${id}\naz disk delete --ids ${id} --yes`;
  return `az vm resize --ids ${id} --size ${r.targetSize}`;
}
