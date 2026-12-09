import { PanResponder } from 'react-native';
import type {
  extractedProps,
  ResponderInstanceProps,
  ResponderProps,
} from './types';
import SvgTouchableMixin, { isTouchableAttached } from '../SvgTouchableMixin';
import {
  hasTouchableProperty,
  type TouchableOnlyProps,
} from '../hasTouchableProperty';

const responderKeys = Object.keys(PanResponder.create({}).panHandlers);
const numResponderKeys = responderKeys.length;

export default function extractResponder(
  o: extractedProps,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  props: { [x: string]: any } & ResponderProps,
  ref: ResponderInstanceProps
) {
  const { pointerEvents } = props;

  let responsible = false;
  for (let i = 0; i < numResponderKeys; i++) {
    const key = responderKeys[i];
    const value = props[key];
    if (value) {
      responsible = true;
      o[key] = value;
    }
  }

  if (pointerEvents) {
    o.pointerEvents = pointerEvents;
  }

  const touchable = hasTouchableProperty(props as TouchableOnlyProps);

  if (touchable) {
    if (!isTouchableAttached(ref)) {
      // The element received touchable props after construction; attach
      // the per-instance state and bound responder callbacks lazily.
      SvgTouchableMixin(ref as ResponderInstanceProps & { state: unknown });
    }
    responsible = true;
    o.onResponderMove = ref.touchableHandleResponderMove;
    o.onResponderGrant = ref.touchableHandleResponderGrant;
    o.onResponderRelease = ref.touchableHandleResponderRelease;
    o.onResponderTerminate = ref.touchableHandleResponderTerminate;
    o.onStartShouldSetResponder = ref.touchableHandleStartShouldSetResponder;
    o.onResponderTerminationRequest =
      ref.touchableHandleResponderTerminationRequest;
  }

  if (responsible) {
    o.responsible = true;
  }
}
