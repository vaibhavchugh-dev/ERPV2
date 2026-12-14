namespace CimmpleAPI.Services
{
    /// <summary>
    /// Shared rules for when a CO Buy line may ship based on vendor PO receipt.
    /// </summary>
    public static class BuyFulfillmentRules
    {
        /// <summary>
        /// Qty available to ship for a Buy line given ordered, already shipped, and PO received.
        /// Partial receipt is allowed: ship up to what has been received.
        /// </summary>
        public static int AvailableToShip(int qtyOrdered, int shippedQty, int receivedQty)
        {
            var remainingOnOrder = Math.Max(0, qtyOrdered - Math.Max(0, shippedQty));
            var remainingReceived = Math.Max(0, receivedQty - Math.Max(0, shippedQty));
            return Math.Min(remainingOnOrder, remainingReceived);
        }

        /// <summary>
        /// True when there is at least one unit received that has not yet been shipped.
        /// </summary>
        public static bool IsBuyReady(int qtyOrdered, int shippedQty, int receivedQty) =>
            AvailableToShip(qtyOrdered, shippedQty, receivedQty) > 0;
    }
}
