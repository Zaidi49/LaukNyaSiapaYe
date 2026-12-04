import { serverError } from "@/lib/api";
import { createHostToken } from "@/lib/host-token";
import { createSampleBill } from "@/lib/sample-bill";
import { getBillStore } from "@/lib/store";

export async function POST() {
  try {
    const bill = await getBillStore().seedBill(createSampleBill());
    return Response.json(
      { billId: bill.id, hostToken: createHostToken(bill.id) },
      { status: 201 },
    );
  } catch (e) {
    return serverError(e);
  }
}
