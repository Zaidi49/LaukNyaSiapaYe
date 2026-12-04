import { notFound } from "next/navigation";
import { SplitRoom } from "@/components/split-room";
import { calculateBill } from "@/lib/calc";
import { getBillStore } from "@/lib/store";

// Bill data is per-request (live split room), so this route blocks instead of
// prerendering a static shell.
export const instant = false;

export default async function BillPage({ params }: PageProps<"/b/[id]">) {
  const { id } = await params;
  const snapshot = await getBillStore().getBill(id);
  if (!snapshot) notFound();

  return (
    <SplitRoom
      bill={snapshot.bill}
      items={snapshot.items}
      participants={snapshot.participants}
      claims={snapshot.claims}
      calc={calculateBill(snapshot.bill, snapshot.items, snapshot.participants, snapshot.claims)}
    />
  );
}
