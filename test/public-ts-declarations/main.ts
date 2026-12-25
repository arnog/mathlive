import { MathfieldElement, Keybinding, version } from 'mathlive';
import { Mathfield, MathfieldProps } from 'solid-mathlive';

console.log(version);
const bindings: Keybinding[] = [];
const mf = new MathfieldElement({});
mf.keybindings = bindings;

const props: MathfieldProps = {
  value: 'x',
  smartFence: false,
  onInput: (ev) => console.log(ev.currentTarget.value),
  onMoveOut: (ev) => console.log(ev.detail.direction),
};
const component: (props: MathfieldProps) => MathfieldElement = Mathfield;
console.log(component(props));
