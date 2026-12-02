import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Ragdoll Sandbox" },
      { name: "description", content: "Grab, drag and throw a pixel ragdoll around a physics playground." },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <iframe
      src="/game/index.html"
      title="Ragdoll Sandbox"
      className="block h-screen w-screen border-0"
    />
  );
}
