/** Resolves once the page, as it is now, has been drawn. */
export const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
