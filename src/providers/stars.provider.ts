export interface StarsProvider {
    checkRecipient(username: string): Promise<boolean>;

    getPrice(quantity: number): Promise<number>;

    testOrder(
        orderId: string,
        username: string,
        quantity: number
    ): Promise<{
        priceUsdt: number;
    }>;
}