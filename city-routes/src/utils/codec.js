// Кодирование типизированных массивов в base64 для сохранений.

export function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(str, expectedLength) {
  const bin = atob(str);
  if (expectedLength !== undefined && bin.length !== expectedLength) {
    throw new Error(`Неверная длина массива: ${bin.length} вместо ${expectedLength}`);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
