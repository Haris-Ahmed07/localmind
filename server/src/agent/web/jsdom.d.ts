// jsdom has no bundled types. The @types package would add the DOM lib to the whole server. This is the small part we use.
declare module 'jsdom' {
  export interface DomElement {
    textContent: string | null;
    innerHTML: string;
    getAttribute(name: string): string | null;
    querySelector(selector: string): DomElement | null;
    querySelectorAll(selector: string): ArrayLike<DomElement>;
  }
  export interface DomDocument extends DomElement {
    title: string;
    body: DomElement | null;
    cloneNode(deep: boolean): DomDocument;
  }
  export class JSDOM {
    constructor(html?: string, options?: { url?: string });
    readonly window: { readonly document: DomDocument; close(): void };
  }
}
