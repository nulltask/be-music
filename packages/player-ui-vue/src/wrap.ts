import {
  defineComponent,
  h,
  onBeforeMount,
  onMounted,
  shallowRef,
  watch,
  type ComponentObjectPropsOptions,
  type DefineComponent,
} from 'vue';
import { defineBeMusicElements, type BeMusicUIEventMap } from '@be-music/player-ui';

type Pascal<S extends string> = S extends `${infer A}-${infer B}` ? `${Capitalize<A>}${Pascal<B>}` : Capitalize<S>;
export type BeMusicVueEventHandlers<K extends keyof BeMusicUIEventMap> = {
  [P in K as `on${Pascal<P>}`]?: (detail: BeMusicUIEventMap[P]) => void;
};
export interface BeMusicVueElementRef {
  readonly element: HTMLElement | undefined;
  focusSearch(): void;
}
export function wrap<Props extends object, K extends keyof BeMusicUIEventMap>(
  name: string,
  tag: string,
  properties: readonly (keyof Props & string)[],
  events: readonly K[],
): DefineComponent<Props & BeMusicVueEventHandlers<K>, BeMusicVueElementRef> {
  const Component = defineComponent({
    name,
    inheritAttrs: false,
    props: Object.fromEntries(
      properties.map((key) => [
        key,
        ['compact', 'disabled', 'launching'].includes(key)
          ? { type: Boolean, default: undefined }
          : key === 'selectedIndex'
            ? { type: Number, default: undefined }
            : null,
      ]),
    ) as ComponentObjectPropsOptions<Props>,
    emits: [...events],
    setup(props, { attrs, emit, expose, slots }) {
      const element = shallowRef<HTMLElement & { focusSearch?: () => void }>();
      onBeforeMount(() => defineBeMusicElements());
      expose({ element, focusSearch: () => element.value?.focusSearch?.() });
      const listeners = Object.fromEntries(
        events.map((event) => [
          `on${event[0]!.toUpperCase()}${event.slice(1)}`,
          (value: CustomEvent<BeMusicUIEventMap[K]>) => emit(event, value.detail),
        ]),
      );
      const values = props as unknown as Props;
      const defaults = new Map<string, unknown>();
      // Vue's own property binding turns `undefined` into '' or 0, so the element takes its properties here: a prop that
      // is not set, or no longer set, leaves the element's default.
      const assign = (): void => {
        const target = element.value as unknown as Record<string, unknown> | undefined;
        if (target === undefined) return;
        for (const key of properties) {
          const value = values[key];
          if (value === undefined && !defaults.has(key)) continue;
          if (!defaults.has(key)) defaults.set(key, target[key]);
          target[key] = value === undefined ? defaults.get(key) : value;
        }
      };
      onMounted(assign);
      watch(() => properties.map((key) => values[key]), assign, { flush: 'post' });
      return () => h(tag, { ...attrs, ...listeners, ref: element }, slots.default?.());
    },
  });
  return Component as unknown as DefineComponent<Props & BeMusicVueEventHandlers<K>, BeMusicVueElementRef>;
}
