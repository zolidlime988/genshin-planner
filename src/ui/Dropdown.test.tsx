import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dropdown, type DropdownOption } from "./Dropdown";

afterEach(cleanup);

const options: ReadonlyArray<DropdownOption> = [
  { value: "sig", label: "Silverdawn · 5-star", badge: "Signature · Prerelease", ariaLabel: "Silverdawn · 5-star · Signature · Prerelease" },
  { value: "pre-1", label: "Blazing Lionfang · 4-star", group: "Prerelease", badge: "Prerelease", ariaLabel: "Blazing Lionfang · 4-star · Prerelease" },
  { value: "", label: "No weapon" },
  { value: "other-1", label: "Calamity Queller · 5-star", group: "Other weapons" },
  { value: "other-2", label: "Staff of Homa · 5-star", group: "Other weapons" },
];

describe("Dropdown", () => {
  it("opens, filters with inline search, renders groups, and selects an option", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Dropdown
        name="weaponId"
        ariaLabel="Owned / planned weapon"
        value=""
        options={options}
        searchable
        searchPlaceholder="Search weapons…"
        onChange={onChange}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Owned / planned weapon" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveTextContent("No weapon");

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox", { name: "Owned / planned weapon" });
    expect(within(listbox).getByText("Prerelease", { selector: ".rr-dropdown-group" })).toBeInTheDocument();
    expect(within(listbox).getByText("Other weapons", { selector: ".rr-dropdown-group" })).toBeInTheDocument();

    const search = screen.getByRole("searchbox", { name: "Search weapons…" });
    await user.type(search, "Homa");
    expect(within(listbox).getAllByRole("option")).toHaveLength(1);

    await user.click(within(listbox).getByRole("option", { name: /Staff of Homa/ }));
    expect(onChange).toHaveBeenCalledWith("other-2");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("supports keyboard navigation, typeahead, outside-click dismiss, and FormData submission", async () => {
    const user = userEvent.setup();
    const submitted: string[] = [];
    render(
      <div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const value = data.get("priority");
            if (typeof value === "string") submitted.push(value);
          }}
        >
          <Dropdown
            name="priority"
            ariaLabel="Priority"
            defaultValue="Must"
            options={[
              { value: "Must", label: "Must" },
              { value: "Next", label: "Next" },
              { value: "Later", label: "Later" },
            ]}
          />
          <button type="submit">Save</button>
        </form>
        <button type="button">Outside target</button>
      </div>,
    );

    const trigger = screen.getByRole("combobox", { name: "Priority" });
    trigger.focus();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(trigger).toHaveAttribute("data-value", "Next");

    await user.click(trigger);
    expect(screen.getByRole("listbox", { name: "Priority" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Outside target" }));
    expect(screen.queryByRole("listbox", { name: "Priority" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(submitted).toEqual(["Next"]);
  });

  it("closes on Escape without propagating to parent document Escape handlers", async () => {
    const user = userEvent.setup();
    const parentEscape = vi.fn();
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) parentEscape();
    });

    render(
      <Dropdown
        ariaLabel="Sort order"
        defaultValue="a"
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ]}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Sort order" });
    await user.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(parentEscape).not.toHaveBeenCalled();
  });
});
