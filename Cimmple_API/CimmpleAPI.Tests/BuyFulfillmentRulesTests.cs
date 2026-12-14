using CimmpleAPI.Services;

namespace CimmpleAPI.Tests;

public class BuyFulfillmentRulesTests
{
    [Theory]
    [InlineData(10, 0, 0, 0, false)]
    [InlineData(10, 0, 4, 4, true)]
    [InlineData(10, 0, 10, 10, true)]
    [InlineData(10, 0, 15, 10, true)]
    [InlineData(10, 4, 4, 0, false)]
    [InlineData(10, 4, 7, 3, true)]
    [InlineData(10, 10, 10, 0, false)]
    [InlineData(10, 2, 0, 0, false)]
    public void Partial_receipt_limits_available_to_ship(
        int ordered, int shipped, int received, int expectedAvailable, bool expectedReady)
    {
        Assert.Equal(expectedAvailable, BuyFulfillmentRules.AvailableToShip(ordered, shipped, received));
        Assert.Equal(expectedReady, BuyFulfillmentRules.IsBuyReady(ordered, shipped, received));
    }
}
