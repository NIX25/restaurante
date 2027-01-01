/** Los archivos de public/ viven bajo BASE_URL (en GitHub Pages, /<repo>/). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
