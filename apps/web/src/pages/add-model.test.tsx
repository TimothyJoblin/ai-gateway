import { connectionId } from "@gateway/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Api } from "../api.js";
import { AddModelDialog } from "./add-model.js";

// jsdom has the element but not its methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close() {
    this.open = false;
  };
});
afterEach(cleanup);

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Add model" }));

describe("adding a model with a new key", () => {
  it("keeps the made key selected when the model is refused", async () => {
    const createConnection = vi.fn(async () => ({
      id: connectionId("work-1"),
      name: "Work",
      provider: "openai" as const,
      baseUrl: "https://api.openai.com/v1",
      keyHint: "wxyz",
      createdAt: "2026-12-22T10:00:00.000Z",
    }));
    const createModel = vi
      .fn()
      .mockRejectedValueOnce(new Error("taken already exists"))
      .mockResolvedValue({});
    const onClose = vi.fn();
    render(
      <AddModelDialog
        api={{ createConnection, createModel } as unknown as Api}
        connections={[]}
        reload={async () => {}}
        onClose={onClose}
      />,
    );

    type(/^Name callers use/, "taken");
    type(/^Key name/, "Work");
    type(/^API standard/, "openai");
    type(/^API key/, "sk-secret");
    type(/^Upstream model/, "gpt-x");
    submit();
    await screen.findByText("taken already exists");
    type(/^Name callers use/, "free");
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    expect(createConnection).toHaveBeenCalledExactlyOnceWith({
      name: "Work",
      provider: "openai",
      apiKey: "sk-secret",
      baseUrl: "https://api.openai.com/v1",
    });
    expect(createModel).toHaveBeenLastCalledWith({
      id: "free",
      upstreamModel: "gpt-x",
      connectionId: "work-1",
    });
    expect(screen.queryByLabelText(/^API key/)).toBeNull();
  });
});
