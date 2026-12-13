import * as Vue from 'vue';

export const node = (type, text = '') => ({ type, text, children: [], props: {}, parent: null });
function remove(el) {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
  el.parent = null;
}
export const renderer = Vue.createRenderer({
  createElement: type => node(type), createText: text => node('text', text), createComment: () => node('comment'),
  patchProp: (el, key, _, value) => { el.props[key] = value; },
  setText: (el, text) => { el.text = text; },
  setElementText: (el, text) => { el.text = text; el.children = []; },
  parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  remove,
  insert(el, parent, before) {
    remove(el);
    parent.children.splice(before ? parent.children.indexOf(before) : parent.children.length, 0, el);
    el.parent = parent;
  },
});
export const stub = name => ({ inheritAttrs: false, setup: (_, { attrs, slots }) => () =>
  Vue.h(name, attrs, Object.values(slots).flatMap(slot => slot())),
});
export const flat = el => [el, ...el.children.flatMap(flat)];
