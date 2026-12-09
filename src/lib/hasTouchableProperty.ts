export interface TouchableOnlyProps {
  disabled?: boolean | null;
  onPress?: unknown;
  onPressIn?: unknown;
  onPressOut?: unknown;
  onLongPress?: unknown;
  delayPressIn?: number | null;
  delayPressOut?: number | null;
  delayLongPress?: number | null;
}

export const hasTouchableProperty = (
  props: TouchableOnlyProps | null | undefined
): boolean =>
  !!props &&
  (props.disabled != null ||
    !!props.onPress ||
    !!props.onPressIn ||
    !!props.onPressOut ||
    !!props.onLongPress ||
    !!props.delayPressIn ||
    !!props.delayPressOut ||
    !!props.delayLongPress);
