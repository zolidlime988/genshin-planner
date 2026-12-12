import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useListMotion } from "./motion";

const original = Object.getOwnPropertyDescriptor(Element.prototype, "animate");

afterEach(() => {
  cleanup();
  if (original) Object.defineProperty(Element.prototype, "animate", original);
  else Reflect.deleteProperty(Element.prototype, "animate");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function List({ ids, label }: { ids: string[]; label: string }) {
  const list = useListMotion<HTMLDivElement>();
  return <div ref={list}>{ids.map((id) => <div key={id}><button>{label} {id}</button></div>)}</div>;
}

function mockLayout() {
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: animate });
  const measure = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return Array.from(this.parentElement!.children).indexOf(this) * 60;
  });
  return { animate, cancel, measure };
}

it("animates moved rows without reading layout for nested edits and cleans up on detach", async () => {
  const { animate, cancel, measure } = mockLayout();
  const view = render(<List ids={["a", "b", "c"]} label="Plan" />);
  expect(animate).not.toHaveBeenCalled();
  const focused = view.getByText("Plan c");
  focused.focus();
  measure.mockClear();
  await act(async () => view.rerender(<List ids={["a", "b", "c"]} label="Updated" />));
  expect(measure).not.toHaveBeenCalled();
  await act(async () => view.rerender(<List ids={["b", "a", "c"]} label="Updated" />));
  expect(animate).toHaveBeenCalledTimes(2);
  expect(animate).toHaveBeenCalledWith([{ translate: "0px 60px" }, { translate: "0 0" }], expect.any(Object));
  expect(focused).toHaveFocus();
  view.unmount();
  expect(cancel).toHaveBeenCalledTimes(2);
});

it("skips row measurements and animation when reduced motion is enabled", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { animate, measure } = mockLayout();
  const view = render(<List ids={["a", "b"]} label="Plan" />);
  await act(async () => view.rerender(<List ids={["b", "a"]} label="Plan" />));
  expect(measure).not.toHaveBeenCalled();
  expect(animate).not.toHaveBeenCalled();
});
