/** Asks for full certificate checking by name. pg does this for "require" today but plans to stop. */
export const secureUrl = (url: string) => url.replace(/sslmode=(prefer|require|verify-ca)\b/, "sslmode=verify-full");
