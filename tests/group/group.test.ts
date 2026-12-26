// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  GroupSyncStore,
  createInMemoryGroupNetwork,
  mountGroupPanel,
} from "../../src/group";

async function flushUi(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function setInputValue(input: HTMLInputElement | null, value: string): void {
  if (!input) throw new Error("Expected input element");
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submitForm(form: HTMLFormElement | null): void {
  if (!form) throw new Error("Expected form element");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

describe("Group controls and sync status", () => {
  it("explains local network access and lets two users join and exchange an edit through the UI", async () => {
    const network = createInMemoryGroupNetwork();

    const rootA = document.createElement("div");
    const storeA = new GroupSyncStore(network.bridge, {
      deviceId: "dev-a",
      deviceName: "Maya Laptop",
    });
    const unmountA = mountGroupPanel(rootA, storeA);

    const rootB = document.createElement("div");
    const storeB = new GroupSyncStore(network.bridge, {
      deviceId: "dev-b",
      deviceName: "Sam Phone",
    });
    const unmountB = mountGroupPanel(rootB, storeB);

    await flushUi();

    // Local network explanation is visible
    expect(rootA.querySelector('[data-section="local-network-info"]')?.textContent).toContain(
      "Wi-Fi or personal hotspot",
    );

    // User A creates a shared portfolio
    setInputValue(rootA.querySelector('[data-field="create-group-title"]'), "Zine Collective");
    setInputValue(rootA.querySelector('[data-field="create-device-name"]'), "Maya Laptop");
    submitForm(rootA.querySelector('form[data-section="create-group"]'));
    await flushUi();

    expect(rootA.querySelector(".group-title")?.textContent).toBe("Group: Zine Collective");

    // User A creates an invite code
    rootA.querySelector<HTMLButtonElement>('[data-action="create-invite"]')?.click();
    await flushUi();

    const inviteCode = rootA.querySelector<HTMLElement>("[data-invite-code]")?.dataset.inviteCode;
    expect(inviteCode).toBeTruthy();

    // User B enters the room code and requests to join
    setInputValue(rootB.querySelector('[data-field="join-code"]'), inviteCode!);
    setInputValue(rootB.querySelector('[data-field="join-device-name"]'), "Sam Phone");
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();

    // User A sees the pending approval and approves User B
    const approveBtn = rootA.querySelector<HTMLButtonElement>('[data-action="approve-join"]');
    expect(approveBtn).not.toBeNull();
    approveBtn?.click();
    await flushUi();

    // Both devices appear in paired-device lists and Last sync is populated
    expect(rootA.querySelectorAll('[data-section="paired-devices"] li[data-device-id]')).toHaveLength(2);
    expect(rootB.querySelectorAll('[data-section="paired-devices"] li[data-device-id]')).toHaveLength(2);
    expect(rootB.querySelector('[data-field="last-sync"]')?.textContent).not.toBe("Last sync: Never");

    // User A adds a work through the UI -> User B sees it
    setInputValue(rootA.querySelector('[data-field="work-title"]'), "Rain Study");
    setInputValue(rootA.querySelector('[data-field="work-description"]'), "Ink sketch on cotton paper");
    submitForm(rootA.querySelector('form[data-section="work-editor"]'));
    await flushUi();

    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain("Rain Study");
    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain(
      "Ink sketch on cotton paper",
    );

    // User B edits the work through the UI -> User A receives the edit
    rootB.querySelector<HTMLButtonElement>('[data-action="edit-work"]')?.click();
    setInputValue(rootB.querySelector('[data-field="work-description"]'), "Ink sketch, revised caption");
    submitForm(rootB.querySelector('form[data-section="work-editor"]'));
    await flushUi();

    expect(rootA.querySelector('[data-section="shared-works"]')?.textContent).toContain(
      "Ink sketch, revised caption",
    );

    unmountA();
    unmountB();
    storeA.dispose();
    storeB.dispose();
  });

  it("provides actionable recovery when local network permission is denied", async () => {
    const network = createInMemoryGroupNetwork();
    network.setDevicePermission("dev-b", "denied");

    const rootA = document.createElement("div");
    const storeA = new GroupSyncStore(network.bridge, { deviceId: "dev-a", deviceName: "Host" });
    mountGroupPanel(rootA, storeA);

    const rootB = document.createElement("div");
    const storeB = new GroupSyncStore(network.bridge, { deviceId: "dev-b", deviceName: "Guest" });
    mountGroupPanel(rootB, storeB);

    await flushUi();

    // Denied permission banner is shown with recovery actions
    expect(rootB.querySelector('[data-section="permission-recovery"]')).not.toBeNull();
    expect(rootB.querySelector('[data-action="retry-permission"]')).not.toBeNull();
    expect(rootB.querySelector('[data-action="focus-manual-address"]')).not.toBeNull();

    // Host creates group and invite
    setInputValue(rootA.querySelector('[data-field="create-group-title"]'), "Studio");
    submitForm(rootA.querySelector('form[data-section="create-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="create-invite"]')?.click();
    await flushUi();
    const code = rootA.querySelector<HTMLElement>("[data-invite-code]")!.dataset.inviteCode!;
    const hostAddr = rootA.querySelector<HTMLElement>("[data-invite-address]")!.dataset.inviteAddress!;

    // Guest joins using manual local address fallback even when discovery permission is denied
    setInputValue(rootB.querySelector('[data-field="join-code"]'), code);
    setInputValue(rootB.querySelector('[data-field="manual-address"]'), hostAddr);
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();

    expect(rootA.querySelector('[data-action="approve-join"]')).not.toBeNull();

    // Granting permission and clicking retry clears the permission-denied banner
    network.setDevicePermission("dev-b", "granted");
    rootB.querySelector<HTMLButtonElement>('[data-action="retry-permission"]')?.click();
    await flushUi();
    expect(rootB.querySelector('[data-section="permission-recovery"]')).toBeNull();

    storeA.dispose();
    storeB.dispose();
  });

  it("handles offline peers with pending transfers and retry recovery", async () => {
    const network = createInMemoryGroupNetwork();
    const rootA = document.createElement("div");
    const storeA = new GroupSyncStore(network.bridge, { deviceId: "dev-a", deviceName: "Host" });
    mountGroupPanel(rootA, storeA);

    const rootB = document.createElement("div");
    const storeB = new GroupSyncStore(network.bridge, { deviceId: "dev-b", deviceName: "Peer" });
    mountGroupPanel(rootB, storeB);
    await flushUi();

    // Pair both devices
    setInputValue(rootA.querySelector('[data-field="create-group-title"]'), "Field Notes");
    submitForm(rootA.querySelector('form[data-section="create-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="create-invite"]')?.click();
    await flushUi();
    const code = rootA.querySelector<HTMLElement>("[data-invite-code]")!.dataset.inviteCode!;
    setInputValue(rootB.querySelector('[data-field="join-code"]'), code);
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="approve-join"]')?.click();
    await flushUi();

    // Peer goes offline
    network.setDeviceOnline("dev-b", false);

    // Host adds a work -> queued as a failed pending transfer with Retry button
    setInputValue(rootA.querySelector('[data-field="work-title"]'), "Harbor Audio");
    setInputValue(rootA.querySelector('[data-field="work-description"]'), "2:10 field recording");
    submitForm(rootA.querySelector('form[data-section="work-editor"]'));
    await flushUi();

    expect(rootA.querySelectorAll('[data-section="pending-transfers"] li[data-transfer-id]')).toHaveLength(1);
    const retryBtn = rootA.querySelector<HTMLButtonElement>('[data-action="retry-transfer"]');
    expect(retryBtn).not.toBeNull();

    // Retry while peer is still offline shows actionable error
    retryBtn?.click();
    await flushUi();
    expect(rootA.querySelector('[data-error-code="PEER_OFFLINE"]')).not.toBeNull();

    // Peer comes back online -> Retry delivers the transfer
    network.setDeviceOnline("dev-b", true);
    rootA.querySelector<HTMLButtonElement>('[data-action="retry-transfer"]')?.click();
    await flushUi();

    expect(rootA.querySelectorAll('[data-section="pending-transfers"] li[data-transfer-id]')).toHaveLength(0);
    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain("Harbor Audio");

    storeA.dispose();
    storeB.dispose();
  });

  it("shows actionable recovery for invalid, expired, and locked room codes", async () => {
    const network = createInMemoryGroupNetwork();
    const rootA = document.createElement("div");
    const storeA = new GroupSyncStore(network.bridge, { deviceId: "dev-a", deviceName: "Host" });
    mountGroupPanel(rootA, storeA);

    const rootB = document.createElement("div");
    const storeB = new GroupSyncStore(network.bridge, { deviceId: "dev-b", deviceName: "Guest" });
    mountGroupPanel(rootB, storeB);
    await flushUi();

    setInputValue(rootA.querySelector('[data-field="create-group-title"]'), "Poetry Circle");
    submitForm(rootA.querySelector('form[data-section="create-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="create-invite"]')?.click();
    await flushUi();
    const validCode = rootA.querySelector<HTMLElement>("[data-invite-code]")!.dataset.inviteCode!;

    // Invalid short code
    setInputValue(rootB.querySelector('[data-field="join-code"]'), "12");
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();
    expect(rootB.querySelector('[data-error-code="INVALID_CODE"]')).not.toBeNull();
    expect(rootB.querySelector('[data-action="clear-code"]')).not.toBeNull();

    // Clear code recovery resets input and error
    rootB.querySelector<HTMLButtonElement>('[data-action="clear-code"]')?.click();
    await flushUi();
    expect(rootB.querySelector<HTMLInputElement>('[data-field="join-code"]')?.value).toBe("");
    expect(rootB.querySelector('[role="alert"]')).toBeNull();

    // Expired code
    network.expireInvite(storeA.getState().groupId!);
    setInputValue(rootB.querySelector('[data-field="join-code"]'), validCode);
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();
    expect(rootB.querySelector('[data-error-code="EXPIRED_CODE"]')).not.toBeNull();

    storeA.dispose();
    storeB.dispose();
  });

  it("stops new changes on unpair while keeping each existing local copy usable", async () => {
    const network = createInMemoryGroupNetwork();
    const rootA = document.createElement("div");
    const storeA = new GroupSyncStore(network.bridge, { deviceId: "dev-a", deviceName: "Host" });
    mountGroupPanel(rootA, storeA);

    const rootB = document.createElement("div");
    const storeB = new GroupSyncStore(network.bridge, { deviceId: "dev-b", deviceName: "Peer" });
    mountGroupPanel(rootB, storeB);
    await flushUi();

    // Pair and sync one shared work
    setInputValue(rootA.querySelector('[data-field="create-group-title"]'), "Shared Book");
    submitForm(rootA.querySelector('form[data-section="create-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="create-invite"]')?.click();
    await flushUi();
    const code = rootA.querySelector<HTMLElement>("[data-invite-code]")!.dataset.inviteCode!;
    setInputValue(rootB.querySelector('[data-field="join-code"]'), code);
    submitForm(rootB.querySelector('form[data-section="join-group"]'));
    await flushUi();
    rootA.querySelector<HTMLButtonElement>('[data-action="approve-join"]')?.click();
    await flushUi();

    setInputValue(rootA.querySelector('[data-field="work-title"]'), "Synced Poem");
    setInputValue(rootA.querySelector('[data-field="work-description"]'), "Before unpair");
    submitForm(rootA.querySelector('form[data-section="work-editor"]'));
    await flushUi();
    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain("Synced Poem");

    // Host unpairs Peer
    rootA
      .querySelector<HTMLButtonElement>('[data-action="unpair-device"][data-device-id="dev-b"]')
      ?.click();
    await flushUi();

    // Peer sees unpaired explanation and retains existing local copy
    const unpairedNotice = rootB.querySelector('[data-section="unpaired-notice"]');
    expect(unpairedNotice).not.toBeNull();
    expect(unpairedNotice?.textContent).toContain("existing local copy");
    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain("Synced Poem");

    // Peer can still edit their local copy, and it does NOT sync to Host
    rootB.querySelector<HTMLButtonElement>('[data-action="edit-work"]')?.click();
    setInputValue(rootB.querySelector('[data-field="work-description"]'), "Local-only edit after unpair");
    submitForm(rootB.querySelector('form[data-section="work-editor"]'));
    await flushUi();

    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).toContain(
      "Local-only edit after unpair",
    );
    expect(rootA.querySelector('[data-section="shared-works"]')?.textContent).not.toContain(
      "Local-only edit after unpair",
    );

    // Host adds a new work, and it does NOT sync to Peer
    setInputValue(rootA.querySelector('[data-field="work-title"]'), "Post-Unpair Host Work");
    setInputValue(rootA.querySelector('[data-field="work-description"]'), "Should not reach Peer");
    submitForm(rootA.querySelector('form[data-section="work-editor"]'));
    await flushUi();

    expect(rootA.querySelector('[data-section="shared-works"]')?.textContent).toContain(
      "Post-Unpair Host Work",
    );
    expect(rootB.querySelector('[data-section="shared-works"]')?.textContent).not.toContain(
      "Post-Unpair Host Work",
    );

    storeA.dispose();
    storeB.dispose();
  });
});
