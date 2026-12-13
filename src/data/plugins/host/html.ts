/**
 * HTML parsing for plugins (PLG-22). Documents are parsed on the host with
 * htmlparser2 and queried with css-select; the sandbox only ever sees numeric
 * node handles, so no live DOM or script execution is exposed.
 */
import { selectAll, selectOne, is as matches } from 'css-select';
import type { AnyNode, Document, Element } from 'domhandler';
import { isTag, isText } from 'domhandler';
import { getAttributeValue, getInnerHTML, getOuterHTML, getParent, textContent } from 'domutils';
import { parseDocument } from 'htmlparser2';

import { SourceError } from '../../../domain/sources/errors';

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Per-call store of parsed documents and node handles. Cleared after each call. */
export class HtmlStore {
  private nodes: AnyNode[] = [];
  private ids = new Map<AnyNode, number>();
  private bases = new Map<AnyNode, string | undefined>();

  clear(): void {
    this.nodes = [];
    this.ids = new Map();
    this.bases = new Map();
  }

  get size(): number {
    return this.nodes.length;
  }

  /** Handles are stable: the same node always maps to the same number within a call. */
  private handle(n: AnyNode): number {
    let id = this.ids.get(n);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodes.push(n);
      this.ids.set(n, id);
    }
    return id;
  }

  private node(id: number): AnyNode {
    const n = this.nodes[id];
    if (!n) throw new SourceError('PLUGIN_ERROR', `stale html node handle ${id}`);
    return n;
  }

  private root(n: AnyNode): AnyNode {
    let cur: AnyNode = n;
    while (cur.parent) cur = cur.parent;
    return cur;
  }

  parse(html: string, baseUrl?: string): number {
    if (typeof html !== 'string') throw new SourceError('PLUGIN_ERROR', 'html.parse expects a string');
    const doc: Document = parseDocument(html, { decodeEntities: true, lowerCaseAttributeNames: true });
    this.bases.set(doc, baseUrl);
    return this.handle(doc);
  }

  private run<T>(css: string, fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      throw new SourceError('PLUGIN_ERROR', `bad selector "${css}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  select(id: number, css: string): number[] {
    const n = this.node(id);
    return this.run(css, () => selectAll(css, n as Element)).map((m) => this.handle(m));
  }

  selectFirst(id: number, css: string): number | null {
    const n = this.node(id);
    const m = this.run(css, () => selectOne(css, n as Element));
    return m ? this.handle(m) : null;
  }

  is(id: number, css: string): boolean {
    const n = this.node(id);
    return isTag(n) && this.run(css, () => matches(n, css));
  }

  text(id: number): string {
    return collapse(textContent(this.node(id)));
  }

  ownText(id: number): string {
    const n = this.node(id);
    const kids = 'children' in n ? (n.children as AnyNode[]) : [];
    return collapse(kids.filter(isText).map((t) => t.data).join(' '));
  }

  html(id: number): string {
    return getInnerHTML(this.node(id), { decodeEntities: false });
  }

  outerHtml(id: number): string {
    return getOuterHTML(this.node(id), { decodeEntities: false });
  }

  attr(id: number, name: string): string | null {
    const n = this.node(id);
    return isTag(n) ? (getAttributeValue(n, name.toLowerCase()) ?? null) : null;
  }

  absUrl(id: number, name: string): string | null {
    const v = this.attr(id, name);
    if (v === null || v.trim() === '') return null;
    const base = this.bases.get(this.root(this.node(id)));
    try {
      return new URL(v.trim(), base).toString();
    } catch {
      return null;
    }
  }

  parent(id: number): number | null {
    const p = getParent(this.node(id));
    return p && isTag(p) ? this.handle(p) : null;
  }

  children(id: number): number[] {
    const n = this.node(id);
    const kids = 'children' in n ? (n.children as AnyNode[]) : [];
    return kids.filter(isTag).map((k) => this.handle(k));
  }

  private sibling(id: number, dir: 'next' | 'prev'): number | null {
    let cur: AnyNode | null = this.node(id);
    do cur = dir === 'next' ? cur.next : cur.prev;
    while (cur && !isTag(cur));
    return cur ? this.handle(cur) : null;
  }

  next(id: number): number | null {
    return this.sibling(id, 'next');
  }

  prev(id: number): number | null {
    return this.sibling(id, 'prev');
  }
}
