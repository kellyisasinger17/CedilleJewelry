import { getStore } from '@netlify/blobs';
export const deliveryStore = () => getStore({name:'order-email-delivery',consistency:'strong'});
