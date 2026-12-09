import * as React from 'react';
import { Component, useEffect, useMemo, useState } from 'react';
import type {
  JsxAST,
  Middleware,
  Styles,
  UriProps,
  UriState,
  XmlAST,
  XmlProps,
  XmlState,
} from 'react-native-svg';
import { camelCase, fetchText, parse, SvgAst } from 'react-native-svg';
import type {
  AttributeSelector,
  Atrule,
  AtrulePrelude,
  CssNode,
  Declaration,
  DeclarationList,
  ListItem,
  PseudoClassSelector,
  Rule,
  Selector,
  SelectorList,
} from 'css-tree';
import csstree, { List } from 'css-tree';
import type { Options } from 'css-select';
import cssSelect, { compile as compileCssSelector } from 'css-select';

const err = console.error.bind(console);

/*
 * Style element inlining experiment based on SVGO
 * https://github.com/svg/svgo/blob/11f9c797411a8de966aacc4cb83dbb3e471757bc/plugins/inlineStyles.js
 * */

/**
 * DOMUtils API for rnsvg AST (used by css-select)
 */
// is the node a tag?
// isTag: ( node:Node ) => isTag:Boolean
function isTag(node: XmlAST | string): node is XmlAST {
  return typeof node === 'object';
}

// get the parent of the node
// getParent: ( node:Node ) => parentNode:Node
// returns null when no parent exists
function getParent(node: XmlAST | string): XmlAST {
  return ((typeof node === 'object' && node.parent) || null) as XmlAST;
}

// get the node's children
// getChildren: ( node:Node ) => children:[Node]
function getChildren(node: XmlAST | string): Array<XmlAST | string> {
  return (typeof node === 'object' && node.children) || [];
}

// get the name of the tag'
// getName: ( elem:ElementNode ) => tagName:String
function getName(elem: XmlAST): string {
  return elem.tag;
}

// get the text content of the node, and its children if it has any
// getText: ( node:Node ) => text:String
// returns empty string when there is no text
function getText(_node: XmlAST | string): string {
  return '';
}

// get the attribute value
// getAttributeValue: ( elem:ElementNode, name:String ) => value:String
// returns null when attribute doesn't exist
function getAttributeValue(elem: XmlAST, name: string): string {
  return (elem.props[name] || null) as string;
}

// takes an array of nodes, and removes any duplicates, as well as any nodes
// whose ancestors are also in the array
function removeSubsets(nodes: Array<XmlAST | string>): Array<XmlAST | string> {
  let idx = nodes.length;
  let node;
  let ancestor;
  let replace;

  // Check if each node (or one of its ancestors) is already contained in the
  // array.
  while (--idx > -1) {
    node = ancestor = nodes[idx];

    // Temporarily remove the node under consideration
    delete nodes[idx];
    replace = true;

    while (ancestor) {
      if (nodes.includes(ancestor)) {
        replace = false;
        nodes.splice(idx, 1);
        break;
      }
      ancestor = (typeof ancestor === 'object' && ancestor.parent) || null;
    }

    // If the node has been found to be unique, re-insert it.
    if (replace) {
      nodes[idx] = node;
    }
  }

  return nodes;
}

// does at least one of passed element nodes pass the test predicate?
function existsOne(
  predicate: (v: XmlAST) => boolean,
  elems: Array<XmlAST | string>
): boolean {
  return elems.some(
    (elem) =>
      typeof elem === 'object' &&
      (predicate(elem) || existsOne(predicate, elem.children))
  );
}

/*
  get the siblings of the node. Note that unlike jQuery's `siblings` method,
  this is expected to include the current node as well
*/
function getSiblings(node: XmlAST | string): Array<XmlAST | string> {
  const parent = typeof node === 'object' && node.parent;
  return (parent && parent.children) || [];
}

// does the element have the named attribute?
function hasAttrib(elem: XmlAST, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(elem.props, name);
}

// finds the first node in the array that matches the test predicate, or one
// of its children
function findOne(
  predicate: (v: XmlAST) => boolean,
  elems: Array<XmlAST | string>
): XmlAST | null {
  let elem: XmlAST | null = null;

  for (let i = 0, l = elems.length; i < l && !elem; i++) {
    const node = elems[i];
    if (typeof node === 'string') {
      /* empty */
    } else if (predicate(node)) {
      elem = node;
    } else {
      const { children } = node;
      if (children.length !== 0) {
        elem = findOne(predicate, children);
      }
    }
  }

  return elem;
}

// finds all of the element nodes in the array that match the test predicate,
// as well as any of their children that match it
function findAll(
  predicate: (v: XmlAST) => boolean,
  nodes: Array<XmlAST | string>,
  result: Array<XmlAST> = []
): Array<XmlAST> {
  for (let i = 0, j = nodes.length; i < j; i++) {
    const node = nodes[i];
    if (typeof node !== 'object') {
      continue;
    }
    if (predicate(node)) {
      result.push(node);
    }
    const { children } = node;
    if (children.length !== 0) {
      findAll(predicate, children, result);
    }
  }

  return result;
}

const cssSelectOpts: Options<XmlAST | string, XmlAST> = {
  xmlMode: true,
  adapter: {
    removeSubsets,
    existsOne,
    getSiblings,
    hasAttrib,
    findOne,
    findAll,
    isTag,
    getParent,
    getChildren,
    getName,
    getText,
    getAttributeValue,
  },
};

type FlatPseudoSelector = {
  item: ListItem<CssNode>;
  list: List<CssNode>;
};
type FlatPseudoSelectorList = FlatPseudoSelector[];
type FlatSelector = {
  item: ListItem<CssNode>;
  atrule: Atrule | null;
  rule: CssNode;
  pseudos: FlatPseudoSelectorList;
};
type FlatSelectorList = FlatSelector[];

/**
 * Flatten a CSS AST to a selectors list.
 *
 * @param {Object} cssAst css-tree AST to flatten
 * @param {Array} selectors
 */
function flattenToSelectors(cssAst: CssNode, selectors: FlatSelectorList) {
  csstree.walk(cssAst, {
    visit: 'Rule',
    enter(rule: CssNode) {
      const { type, prelude } = rule as Rule;
      if (type !== 'Rule') {
        return;
      }
      const atrule = this.atrule;
      (prelude as SelectorList).children.each((node, item) => {
        const { children } = node as Selector;
        const pseudos: FlatPseudoSelectorList = [];
        selectors.push({
          item,
          atrule,
          rule,
          pseudos,
        });
        children.each(({ type: childType }, pseudoItem, list) => {
          if (
            childType === 'PseudoClassSelector' ||
            childType === 'PseudoElementSelector'
          ) {
            pseudos.push({
              item: pseudoItem,
              list,
            });
          }
        });
      });
    },
  });
}

/**
 * Filter selectors by Media Query.
 *
 * @param {Array} selectors to filter
 * @return {Array} Filtered selectors that match the passed media queries
 */
function filterByMqs(selectors: FlatSelectorList) {
  return selectors.filter(({ atrule }) => {
    if (atrule === null) {
      return true;
    }
    const { name, prelude } = atrule;
    const atPrelude = prelude as AtrulePrelude;
    const first = atPrelude && atPrelude.children.first();
    const mq = first && first.type === 'MediaQueryList';
    const query = mq ? csstree.generate(atPrelude) : name;
    return useMqs.includes(query);
  });
}
// useMqs Array with strings of media queries that should pass (<name> <expression>)
const useMqs = ['', 'screen'];

/**
 * Filter selectors by the pseudo-elements and/or -classes they contain.
 *
 * @param {Array} selectors to filter
 * @return {Array} Filtered selectors that match the passed pseudo-elements and/or -classes
 */
function filterByPseudos(selectors: FlatSelectorList) {
  return selectors.filter(({ pseudos }) =>
    usePseudos.includes(
      csstree.generate({
        type: 'Selector',
        children: new List<CssNode>().fromArray(
          pseudos.map((pseudo) => pseudo.item.data)
        ),
      })
    )
  );
}
// usePseudos Array with strings of single or sequence of pseudo-elements and/or -classes that should pass
const usePseudos = [''];

/**
 * Remove pseudo-elements and/or -classes from the selectors for proper matching.
 *
 * @param {Array} selectors to clean
 * @return {Array} Selectors without pseudo-elements and/or -classes
 */
function cleanPseudos(selectors: FlatSelectorList) {
  selectors.forEach(({ pseudos }) =>
    pseudos.forEach((pseudo) => pseudo.list.remove(pseudo.item))
  );
}

type Specificity = [number, number, number];
function specificity(selector: Selector): Specificity {
  let A = 0;
  let B = 0;
  let C = 0;

  selector.children.each(function walk(node: CssNode) {
    switch (node.type) {
      case 'SelectorList':
      case 'Selector':
        node.children.each(walk);
        break;

      case 'IdSelector':
        A++;
        break;

      case 'ClassSelector':
      case 'AttributeSelector':
        B++;
        break;

      case 'PseudoClassSelector':
        switch (node.name.toLowerCase()) {
          case 'not': {
            const children = (node as PseudoClassSelector).children;
            children && children.each(walk);
            break;
          }
          case 'before':
          case 'after':
          case 'first-line':
          case 'first-letter':
            C++;
            break;

          // TODO: support for :nth-*(.. of <SelectorList>), :matches(), :has()

          default:
            B++;
        }
        break;

      case 'PseudoElementSelector':
        C++;
        break;

      case 'TypeSelector': {
        // ignore universal selector
        const { name } = node;
        if (name.charAt(name.length - 1) !== '*') {
          C++;
        }
        break;
      }
    }
  });

  return [A, B, C];
}

/**
 * Compares two selector specificities.
 * extracted from https://github.com/keeganstreet/specificity/blob/master/specificity.js#L211
 *
 * @param {Array} aSpecificity Specificity of selector A
 * @param {Array} bSpecificity Specificity of selector B
 * @return {Number} Score of selector specificity A compared to selector specificity B
 */
function compareSpecificity(
  aSpecificity: Specificity,
  bSpecificity: Specificity
): number {
  for (let i = 0; i < 4; i += 1) {
    if (aSpecificity[i] < bSpecificity[i]) {
      return -1;
    } else if (aSpecificity[i] > bSpecificity[i]) {
      return 1;
    }
  }
  return 0;
}

type Spec = {
  selector: FlatSelector;
  specificity: Specificity;
};
function selectorWithSpecificity(selector: FlatSelector): Spec {
  return {
    selector,
    specificity: specificity(selector.item.data as Selector),
  };
}

/**
 * Compare two simple selectors.
 *
 * @param {Object} a Simple selector A
 * @param {Object} b Simple selector B
 * @return {Number} Score of selector A compared to selector B
 */
function bySelectorSpecificity(a: Spec, b: Spec): number {
  return compareSpecificity(a.specificity, b.specificity);
}

// Run a single pass with the given chunk size.
function pass(arr: Spec[], len: number, chk: number, result: Spec[]) {
  // Step size / double chunk size.
  const dbl = chk * 2;
  // Bounds of the left and right chunks.
  let l, r, e;
  // Iterators over the left and right chunk.
  let li, ri;

  // Iterate over pairs of chunks.
  let i = 0;
  for (l = 0; l < len; l += dbl) {
    r = l + chk;
    e = r + chk;
    if (r > len) {
      r = len;
    }
    if (e > len) {
      e = len;
    }

    // Iterate both chunks in parallel.
    li = l;
    ri = r;
    while (true) {
      // Compare the chunks.
      if (li < r && ri < e) {
        // This works for a regular `sort()` compatible comparator,
        // but also for a simple comparator like: `a > b`
        if (bySelectorSpecificity(arr[li], arr[ri]) <= 0) {
          result[i++] = arr[li++];
        } else {
          result[i++] = arr[ri++];
        }
      }
      // Nothing to compare, just flush what's left.
      else if (li < r) {
        result[i++] = arr[li++];
      } else if (ri < e) {
        result[i++] = arr[ri++];
      }
      // Both iterators are at the chunk ends.
      else {
        break;
      }
    }
  }
}

// Execute the sort using the input array and a second buffer as work space.
// Returns one of those two, containing the final result.
function exec(arr: Spec[], len: number): Spec[] {
  // Rather than dividing input, simply iterate chunks of 1, 2, 4, 8, etc.
  // Chunks are the size of the left or right hand in merge sort.
  // Stop when the left-hand covers all of the array.
  let buffer = new Array(len);
  for (let chk = 1; chk < len; chk *= 2) {
    pass(arr, len, chk, buffer);
    const tmp = arr;
    arr = buffer;
    buffer = tmp;
  }
  return arr;
}

/**
 * Sort selectors stably by their specificity.
 *
 * @param {Array} selectors to be sorted
 * @return {Array} Stable sorted selectors
 */
function sortSelectors(selectors: FlatSelectorList) {
  // Short-circuit when there's nothing to sort.
  const len = selectors.length;
  if (len <= 1) {
    return selectors;
  }
  const specs = selectors.map(selectorWithSpecificity);
  return exec(specs, len).map((s) => s.selector);
}

/*
 * Indexed selector matching.
 *
 * The previous implementation ran a full css-select document walk for every
 * selector, so cost grew linearly with both node and rule counts. Selectors
 * are now compiled once with the same css-select matcher and registered in
 * buckets derived from the right-most (subject) compound. A single document
 * walk only evaluates the compiled predicates of candidate rules, keeping the
 * common case proportional to the number of nodes and actual matches rather
 * than nodes times rules. The compiled css-select predicate stays the final
 * arbiter, so match sets are identical to the per-rule queries.
 */

const ALL_BUCKET = '\0all';
const ID_BUCKET = 'id:';
const CLASS_BUCKET = 'class:';
const TAG_BUCKET = 'tag:';
const ATTR_BUCKET = 'attr:';
const COMPOSITE_SEPARATOR = '\u0001';

type CompiledPredicate = (node: XmlAST) => boolean;

interface SelectorPlan {
  selectorStr: string;
  predicate: CompiledPredicate;
  subjectBuckets: string[];
  requiredAncestorKeys: string[];
}

function attributeSelectorName(node: CssNode): string | null {
  const name = (node as AttributeSelector).name as unknown;
  if (typeof name === 'string') {
    return name;
  }
  if (name && typeof name === 'object' && 'name' in name) {
    const innerName = (name as { name?: unknown }).name;
    if (typeof innerName === 'string') {
      return innerName;
    }
  }
  return null;
}

function compoundDiscriminatorKeys(compound: CssNode[]): string[] {
  const keys: string[] = [];
  for (const node of compound) {
    switch (node.type) {
      case 'IdSelector':
        keys.push(ID_BUCKET + (node as { name: string }).name);
        break;
      case 'ClassSelector':
        keys.push(CLASS_BUCKET + (node as { name: string }).name);
        break;
      case 'AttributeSelector': {
        const name = attributeSelectorName(node);
        if (name) {
          keys.push(ATTR_BUCKET + name);
        }
        break;
      }
      case 'TypeSelector': {
        const name = (node as { name: string }).name;
        if (name && name.charAt(name.length - 1) !== '*') {
          keys.push(TAG_BUCKET + name);
        }
        break;
      }
      default:
        break;
    }
  }
  return keys;
}

function strongestDiscriminatorKey(keys: string[]): string | undefined {
  return (
    keys.find((key) => key.startsWith(ID_BUCKET)) ??
    keys.find((key) => key.startsWith(CLASS_BUCKET)) ??
    keys.find((key) => key.startsWith(ATTR_BUCKET)) ??
    keys.find((key) => key.startsWith(TAG_BUCKET))
  );
}

/**
 * Split a css-tree selector into compounds and the combinators between them.
 * A WhiteSpace node is the descendant combinator; a Combinator node carries
 * `>` / `+` / `~`.
 */
function splitSelectorCompounds(selector: Selector): {
  compounds: CssNode[][];
  combinators: string[];
} {
  const compounds: CssNode[][] = [[]];
  const combinators: string[] = [];
  selector.children.each((node) => {
    const lastCompound = compounds[compounds.length - 1];
    if (node.type === 'WhiteSpace') {
      if (lastCompound.length > 0) {
        combinators.push(' ');
        compounds.push([]);
      }
    } else if (node.type === 'Combinator') {
      const combinator = (node as { name?: string }).name;
      if (lastCompound.length > 0 && combinator) {
        combinators.push(combinator);
        compounds.push([]);
      }
    } else {
      lastCompound.push(node);
    }
  });
  while (compounds.length > 1 && compounds[compounds.length - 1].length === 0) {
    compounds.pop();
    combinators.pop();
  }
  return { compounds, combinators };
}

function buildSelectorPlan(
  flat: FlatSelector,
  compilePredicate: (selectorStr: string) => CompiledPredicate
): SelectorPlan {
  const selectorNode = flat.item.data as Selector;
  const selectorStr = csstree.generate(selectorNode);
  const predicate = compilePredicate(selectorStr);
  const { compounds, combinators } = splitSelectorCompounds(selectorNode);
  const subject = compounds[compounds.length - 1] ?? [];
  const subjectBuckets = compoundDiscriminatorKeys(subject);

  // For descendant/child-only selectors every compound before the subject
  // matches an ancestor of the element. One discriminator key per such
  // compound is a cheap necessary condition used to narrow candidates; the
  // compiled predicate still performs the exact match. Sibling combinators
  // are skipped here because they involve siblings rather than ancestors.
  const requiredAncestorKeys: string[] = [];
  const onlyAncestorCombinators = combinators.every(
    (combinator) => combinator === ' ' || combinator === '>'
  );
  if (compounds.length > 1 && onlyAncestorCombinators) {
    for (const compound of compounds.slice(0, -1)) {
      const key = strongestDiscriminatorKey(
        compoundDiscriminatorKeys(compound)
      );
      if (key) {
        requiredAncestorKeys.push(key);
      }
    }
  }

  return { selectorStr, predicate, subjectBuckets, requiredAncestorKeys };
}

function kebabCaseKey(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function elementBucketKeys(
  element: XmlAST,
  vocabulary?: Set<string>
): string[] {
  const keys: string[] = [];
  const pushKey = (key: string) => {
    if (!vocabulary || vocabulary.has(key)) {
      keys.push(key);
    }
  };
  pushKey(TAG_BUCKET + element.tag);
  const { props } = element;
  const id = props.id;
  if (typeof id === 'string') {
    pushKey(ID_BUCKET + id);
  }
  const className = props.class;
  if (typeof className === 'string') {
    for (const name of className.split(/\s+/)) {
      if (name.length > 0) {
        pushKey(CLASS_BUCKET + name);
      }
    }
  }
  // The XML parser camel-cases attribute names (stroke-width -> strokeWidth);
  // index both forms so attribute-selector buckets stay reachable. The
  // compiled adapter-backed predicate remains the exact matching authority.
  for (const key of Object.keys(props)) {
    pushKey(ATTR_BUCKET + key);
    if (/[A-Z]/.test(key)) {
      const kebabKey = kebabCaseKey(key);
      if (kebabKey !== key) {
        pushKey(ATTR_BUCKET + kebabKey);
      }
    }
  }
  return keys;
}

function matchSelectorsInDocument(
  document: XmlAST,
  plans: Array<SelectorPlan | null>,
  buckets: Map<string, number[]>,
  keyVocabulary: Set<string>
): Array<XmlAST[]> {
  const matches: Array<XmlAST[]> = plans.map(() => []);
  const ancestorCounts = new Map<string, number>();
  const ancestorKeys = new Set<string>();
  const retainKey = (key: string) => {
    ancestorCounts.set(key, (ancestorCounts.get(key) ?? 0) + 1);
    ancestorKeys.add(key);
  };
  const releaseKey = (key: string) => {
    const count = (ancestorCounts.get(key) ?? 1) - 1;
    if (count <= 0) {
      ancestorCounts.delete(key);
      ancestorKeys.delete(key);
    } else {
      ancestorCounts.set(key, count);
    }
  };

  // ancestorKeys contains the root <svg> plus strict ancestors of the current
  // element. Combinator matching can walk through the root via parent links,
  // so its keys participate as ancestor keys too.
  for (const key of elementBucketKeys(document, keyVocabulary)) {
    retainKey(key);
  }

  const visit = (element: XmlAST) => {
    const ownKeys = elementBucketKeys(element, keyVocabulary);
    const candidates = new Set<number>();
    const collectBucket = (bucketKey: string) => {
      const ruleIndices = buckets.get(bucketKey);
      if (ruleIndices) {
        for (const ruleIndex of ruleIndices) {
          candidates.add(ruleIndex);
        }
      }
    };
    collectBucket(ALL_BUCKET);
    for (const key of ownKeys) {
      collectBucket(key);
      // Composite buckets pair a subject key of this element with an ancestor
      // anchor key, giving selective lookup for descendant/child rules such as
      // `.icon-3 path` without scanning every rule sharing the `path` tag.
      for (const ancestorKey of ancestorKeys) {
        collectBucket(key + COMPOSITE_SEPARATOR + ancestorKey);
      }
    }

    for (const ruleIndex of candidates) {
      const plan = plans[ruleIndex];
      if (!plan) {
        continue;
      }
      if (plan.requiredAncestorKeys.some((key) => !ancestorKeys.has(key))) {
        continue;
      }
      if (plan.predicate(element)) {
        matches[ruleIndex].push(element);
      }
    }

    for (const key of ownKeys) {
      retainKey(key);
    }

    for (const child of element.children) {
      if (typeof child === 'object') {
        visit(child);
      }
    }

    for (const key of ownKeys) {
      releaseKey(key);
    }
  };

  for (const child of document.children) {
    if (typeof child === 'object') {
      visit(child);
    }
  }

  return matches;
}

const declarationParseProps = {
  context: 'declarationList',
  parseValue: false,
};
function CSSStyleDeclaration(
  ast: XmlAST,
  variables: Map<string, string> = new Map()
) {
  const { props, styles } = ast;
  if (!props.style) {
    props.style = {};
  }
  const style = props.style as Styles;
  const priority = new Map();
  ast.style = style;
  ast.priority = priority;
  if (!styles || styles.length === 0) {
    return;
  }
  try {
    const declarations = csstree.parse(
      styles,
      declarationParseProps
    ) as DeclarationList;
    declarations.children.each((node) => {
      try {
        const { property, value, important } = node as Declaration;
        if (typeof property !== 'string') {
          return;
        }
        const name = property.trim();
        priority.set(name, important);
        const rawValue = csstree.generate(value).trim();
        style[camelCase(name)] = resolveVariables(rawValue, variables);
      } catch (styleError) {
        if (
          styleError instanceof Error &&
          styleError.message !== 'Unknown node type: undefined'
        ) {
          console.warn(
            "Warning: Parse error when parsing inline styles, style properties of this element cannot be used. The raw styles can still be get/set using .attr('style').value. Error details: " +
              styleError
          );
        }
      }
    });
  } catch (parseError) {
    console.warn(
      "Warning: Parse error when parsing inline styles, style properties of this element cannot be used. The raw styles can still be get/set using .attr('style').value. Error details: " +
        parseError
    );
  }
}

interface StyledAST extends XmlAST {
  style: Styles;
  priority: Map<string, boolean | undefined>;
}
function initStyle(
  selectedEl: XmlAST,
  variables: Map<string, string>
): StyledAST {
  if (!selectedEl.style) {
    CSSStyleDeclaration(selectedEl, variables);
  }
  return selectedEl as StyledAST;
}

/**
 * Find the closest ancestor of the current element.
 * @param node
 * @param elemName
 * @return {?Object}
 */
function closestElem(node: XmlAST, elemName: string) {
  let elem: XmlAST | null = node;
  while ((elem = elem.parent) && elem.tag !== elemName) {
    /* empty */
  }
  return elem;
}

const parseProps = {
  parseValue: false,
  parseCustomProperty: false,
};

/**
 * Moves + merges styles from style elements to element styles
 *
 * Options
 *   useMqs (default: ['', 'screen'])
 *     what media queries to be used
 *     empty string element for styles outside media queries
 *
 *   usePseudos (default: [''])
 *     what pseudo-classes/-elements to be used
 *     empty string element for all non-pseudo-classes and/or -elements
 *
 * @param {Object} document document element
 *
 * @author strarsis <strarsis@gmail.com>
 * @author modified by: msand <msand@abo.fi>
 */

function extractVariables(
  stylesheet: CssNode,
  variables: Map<string, string> = new Map()
): Map<string, string> {
  csstree.walk(stylesheet, {
    visit: 'Declaration',
    enter(node) {
      const { property, value } = node as Declaration;
      if (typeof property === 'string' && property.startsWith('--')) {
        const variableName = property.trim();
        const variableValue = csstree.generate(value).trim();
        variables.set(variableName, variableValue);
      }
    },
  });

  return variables;
}

// Matches var(--name), var(--name, fallback) and one level of nested
// parentheses inside the fallback (e.g. var(--x, rgb(1, 2, 3))).
const varReferencePattern =
  /var\(\s*(--[^,()\s]+)\s*(?:,\s*((?:[^()]+|\([^()]*\))*))?\)/g;

function resolveVariables(
  value: string | CssNode | undefined,
  variables: Map<string, string>
): string {
  if (value === undefined) {
    return '';
  }
  const valueStr = typeof value === 'string' ? value : csstree.generate(value);
  let current = valueStr;
  // Iterate to resolve chains such as --a: var(--b) and forward references.
  // The pass cap keeps cyclic variable definitions from overflowing the stack
  // or aborting the whole stylesheet pass.
  for (let pass = 0; pass < 32; pass += 1) {
    let changed = false;
    const next = current.replace(
      varReferencePattern,
      (_match, variableName: string, fallback?: string) => {
        changed = true;
        const resolvedValue = variables.get(variableName.trim());
        if (resolvedValue !== undefined) {
          return resolvedValue;
        }
        return fallback !== undefined ? fallback : '';
      }
    );
    if (!changed || next === current) {
      return next;
    }
    current = next;
  }
  return current;
}

const propsToResolve = [
  'color',
  'fill',
  'floodColor',
  'lightingColor',
  'stopColor',
  'stroke',
];
const resolveElementVariables = (
  element: XmlAST,
  variables: Map<string, string>
) =>
  propsToResolve.forEach((prop) => {
    const value = element.props[prop];
    if (typeof value === 'string' && value.includes('var(')) {
      element.props[prop] = resolveVariables(value, variables);
    }
  });

export const inlineStyles: Middleware = function inlineStyles(
  document: XmlAST
) {
  // collect <style/>s
  const styleElements = cssSelect('style', document, cssSelectOpts);

  // no <styles/>s, nothing to do
  if (styleElements.length === 0) {
    return document;
  }

  const selectors: FlatSelectorList = [];
  // Custom properties from every <style/> element share one map so variables
  // declared in a different block (or after their reference) stay visible.
  const variables = new Map<string, string>();

  for (const element of styleElements) {
    const { children } = element;
    if (!children.length || closestElem(element, 'foreignObject')) {
      // skip empty <style/>s or <foreignObject> content.
      continue;
    }

    // collect <style/>s and their css ast
    try {
      const styleString = children.join('');
      const stylesheet = csstree.parse(styleString, parseProps);

      extractVariables(stylesheet, variables);
      flattenToSelectors(stylesheet, selectors);
    } catch (parseError) {
      console.warn(
        'Warning: Parse error of styles of <style/> element, skipped. Error details: ' +
          parseError
      );
    }
  }

  // filter for mediaqueries to be used or without any mediaquery
  const selectorsMq = filterByMqs(selectors);

  // filter for pseudo elements to be used
  const selectorsPseudo = filterByPseudos(selectorsMq);

  // remove PseudoClass from its SimpleSelector for proper matching
  cleanPseudos(selectorsPseudo);

  // stable sort selectors
  const sortedSelectors = sortSelectors(selectorsPseudo).reverse();

  // Compile every selector once with the same css-select matcher used by the
  // old per-rule queries, and build candidate buckets for the single walk.
  const compilePredicate = (selectorStr: string): CompiledPredicate =>
    compileCssSelector(
      selectorStr,
      cssSelectOpts
    ) as unknown as CompiledPredicate;

  const plans: Array<SelectorPlan | null> = sortedSelectors.map((flat) => {
    try {
      return buildSelectorPlan(flat, compilePredicate);
    } catch (compileError) {
      if (compileError instanceof SyntaxError) {
        console.warn(
          'Warning: Syntax error when trying to select \n\n' +
            csstree.generate(flat.item.data) +
            '\n\n, skipped. Error details: ' +
            compileError
        );
        return null;
      }
      throw compileError;
    }
  });

  const buckets = new Map<string, number[]>();
  const keyVocabulary = new Set<string>([ALL_BUCKET]);
  plans.forEach((plan, ruleIndex) => {
    if (!plan) {
      return;
    }
    plan.subjectBuckets.forEach((key) => keyVocabulary.add(key));
    plan.requiredAncestorKeys.forEach((key) => keyVocabulary.add(key));
    const registerBucket = (bucketKey: string) => {
      const bucket = buckets.get(bucketKey);
      if (bucket) {
        bucket.push(ruleIndex);
      } else {
        buckets.set(bucketKey, [ruleIndex]);
      }
    };
    if (plan.subjectBuckets.length === 0) {
      registerBucket(ALL_BUCKET);
    } else if (plan.requiredAncestorKeys.length === 0) {
      plan.subjectBuckets.forEach(registerBucket);
    } else {
      // Register every (subject key x ancestor anchor key) pair so an element
      // can locate the rule through a direct map lookup instead of scanning a
      // shared subject bucket (e.g. all `... path` rules).
      for (const subjectKey of plan.subjectBuckets) {
        for (const ancestorKey of plan.requiredAncestorKeys) {
          registerBucket(subjectKey + COMPOSITE_SEPARATOR + ancestorKey);
        }
      }
    }
  });

  // Resolve var() in presentation attributes in its own traversal. This must
  // run even when every stylesheet selector was filtered out (for example a
  // stylesheet that only declares custom properties on :root).
  if (variables.size > 0) {
    const resolveAttributeVariables = (node: XmlAST) => {
      resolveElementVariables(node, variables);
      for (const child of node.children) {
        if (typeof child === 'object') {
          resolveAttributeVariables(child);
        }
      }
    };
    for (const child of document.children) {
      if (typeof child === 'object') {
        resolveAttributeVariables(child);
      }
    }
  }

  // Match every selector in a single indexed traversal. The compiled
  // css-select predicates guarantee the same hit sets as the old queries.
  const matchesByRule =
    buckets.size === 0
      ? plans.map(() => [] as XmlAST[])
      : matchSelectorsInDocument(document, plans, buckets, keyVocabulary);

  // Apply <style/> to matched elements in stable specificity order.
  for (let ruleIndex = 0; ruleIndex < sortedSelectors.length; ruleIndex += 1) {
    const flat = sortedSelectors[ruleIndex];
    const plan = plans[ruleIndex];
    const { rule } = flat;
    if (rule === null || !plan) {
      continue;
    }
    const matched = matchesByRule[ruleIndex].map((element) =>
      initStyle(element, variables)
    );

    if (matched.length === 0) {
      continue;
    }
    csstree.walk(rule, {
      visit: 'Declaration',
      enter(node: CssNode) {
        try {
          const { property, value, important } = node as Declaration;
          if (typeof property !== 'string') {
            return;
          }
          // Existing inline styles have higher priority. Priority is tracked
          // per property with the inline `!important` flag seeded by
          // CSSStyleDeclaration; rules are visited specificity-descending.
          const name = property.trim();
          const camel = camelCase(name);
          const rawValue = csstree.generate(value).trim();
          const val = resolveVariables(rawValue, variables);
          for (const element of matched) {
            const { style, priority } = element;
            const current = priority.get(name);
            if (current === undefined || current < important) {
              priority.set(name, important as boolean);
              if (val !== undefined) {
                style[camel] = val;
              } else {
                console.warn(`Undefined value for style property: ${camel}`);
              }
            }
          }
        } catch (declarationError) {
          // A single unparseable declaration (e.g. a malformed data URI) must
          // not discard the whole stylesheet or blank the image.
          console.warn(
            'Warning: Failed to apply a CSS declaration, skipped. Error details: ' +
              declarationError
          );
        }
      },
    });
  }

  return document;
};

export function SvgCss(props: XmlProps) {
  const { xml, override, fallback, onError = err } = props;
  try {
    const ast = useMemo<JsxAST | null>(
      () => (xml !== null ? parse(xml, inlineStyles) : null),
      [xml]
    );
    return <SvgAst ast={ast} override={override || props} />;
  } catch (error) {
    onError(error);
    return fallback ?? null;
  }
}

export function SvgCssUri(props: UriProps) {
  const { uri, onError = err, onLoad, fallback } = props;
  const [xml, setXml] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  useEffect(() => {
    uri
      ? fetchText(uri)
          .then((data) => {
            setXml(data);
            onLoad?.();
          })
          .catch((e) => {
            onError(e);
            setIsError(true);
          })
      : setXml(null);
  }, [onError, uri, onLoad]);
  if (isError) {
    return fallback ?? null;
  }
  return <SvgCss xml={xml} override={props} fallback={fallback} />;
}

// Extending Component is required for Animated support.

export class SvgWithCss extends Component<XmlProps, XmlState> {
  state = { ast: null };
  componentDidMount() {
    this.parse(this.props.xml);
  }

  componentDidUpdate(prevProps: { xml: string | null }) {
    const { xml } = this.props;
    if (xml !== prevProps.xml) {
      this.parse(xml);
    }
  }

  parse(xml: string | null) {
    try {
      this.setState({ ast: xml ? parse(xml, inlineStyles) : null });
    } catch (e) {
      this.props.onError ? this.props.onError(e as Error) : console.error(e);
    }
  }

  render() {
    const {
      props,
      state: { ast },
    } = this;
    return <SvgAst ast={ast} override={props.override || props} />;
  }
}

export class SvgWithCssUri extends Component<UriProps, UriState> {
  state = { xml: null };
  componentDidMount() {
    this.fetch(this.props.uri);
  }

  componentDidUpdate(prevProps: { uri: string | null }) {
    const { uri } = this.props;
    if (uri !== prevProps.uri) {
      this.fetch(uri);
    }
  }

  async fetch(uri: string | null) {
    try {
      this.setState({ xml: uri ? await fetchText(uri) : null });
      this.props.onLoad?.();
    } catch (e) {
      this.props.onError ? this.props.onError(e as Error) : console.error(e);
    }
  }

  render() {
    const {
      props,
      state: { xml },
    } = this;
    return <SvgWithCss xml={xml} override={props} />;
  }
}
