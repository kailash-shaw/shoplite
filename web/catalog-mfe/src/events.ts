export interface CartItemAddedDetailV1 {
  v: 1;
  productId: string;
  name: string;
  price: number;
  qty: number;
}

export const CART_ITEM_ADDED_EVENT = 'cart:item-added';

export function emitCartItemAdded(detail: Omit<CartItemAddedDetailV1, 'v'>): void {
  const event = new CustomEvent<CartItemAddedDetailV1>(CART_ITEM_ADDED_EVENT, {
    detail: {
      v: 1,
      ...detail,
    },
    bubbles: true,
    composed: true,
  });
  window.dispatchEvent(event);
}
