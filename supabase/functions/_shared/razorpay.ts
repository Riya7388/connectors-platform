const API = "https://api.razorpay.com/v1/orders"

/**
 * Returns the order to pay with, reusing the last one while it still fits.
 * A new order each time meant that a payment made in another tab, on the older
 * order, was taken by Razorpay but refused by us.
 */
export async function orderFor(
  auth: string, amount: number, receipt: string, previousId: string | null,
): Promise<{ id: string } | { error: string; status: number }> {
  if (previousId) {
    const res = await fetch(`${API}/${encodeURIComponent(previousId)}`, { headers: { Authorization: auth } })
    const previous = await res.json().catch(() => ({}))
    if (res.ok && previous.status === "paid") {
      return { error: `We already received a payment for this. Please do not pay again. Contact support with order ${previousId}.`, status: 409 }
    }
    if (res.ok && previous.amount === amount && previous.currency === "INR") return { id: previousId }
  }
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify({ amount, currency: "INR", receipt: receipt.slice(0, 40) }),
  })
  const order = await res.json().catch(() => ({}))
  if (!res.ok || !order.id) {
    console.error("Razorpay refused the order:", res.status, order?.error?.code)
    return { error: "Failed to create payment order", status: 400 }
  }
  return { id: order.id }
}
