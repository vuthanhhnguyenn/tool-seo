import { nfc } from './normalize';

/** "Màng PE đẹp" -> "mang pe dep" */
export const deaccent = (s: string): string =>
  nfc(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
