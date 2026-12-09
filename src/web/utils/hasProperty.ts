import type { BaseProps } from '../types';
import { hasTouchableProperty as hasTouchableProps } from '../../lib/hasTouchableProperty';

export function hasTouchableProperty(props: BaseProps): boolean {
  return hasTouchableProps(props);
}
