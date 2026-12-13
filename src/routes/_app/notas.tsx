import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, StickyNote } from "lucide-react";
import { z } from "zod";
import { listNotes, type Note } from "@/functions/notes";
import { qk, SYNC_MS } from "@/lib/api";
import { NoteCard, NoteEditor } from "@/components/QuickNotes";
import {
  Button,
  CategorySelect,
  EmptyState,
  ErrorState,
  PageHeader,
  SegmentedTabs,
  Spinner,
  Fab,
} from "@/components/app/kit";

export const Route = createFileRoute("/_app/notas")({
  validateSearch: z.object({ open: z.string().optional(), nueva: z.boolean().optional() }),
  head: () => ({ meta: [{ title: "Notas — Mi Agenda" }] }),
  component: NotesPage,
});

function NotesPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.notes,
    queryFn: () => listNotes(),
    refetchInterval: SYNC_MS,
  });
  const [tab, setTab] = useState<"todas" | "favoritas" | "voz" | "compartidas">("todas");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [editing, setEditing] = useState<Note | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!data) return;
    if (search.open) {
      const n = data.find((x) => x.id === search.open);
      if (n) {
        setEditing(n);
        setOpen(true);
      }
      void navigate({ to: "/notas", search: {}, replace: true });
    } else if (search.nueva) {
      setEditing(null);
      setOpen(true);
      void navigate({ to: "/notas", search: {}, replace: true });
    }
  }, [search.open, search.nueva, data, navigate]);

  const notes = (data ?? []).filter((n) => {
    if (tab === "favoritas" && !n.favorite) return false;
    if (tab === "voz" && !n.attachments.length) return false;
    if (tab === "compartidas" && n.is_owner && !n.shared_out) return false;
    if (category && n.category_id !== category) return false;
    if (date && n.note_date !== date) return false;
    if (q) {
      const s = q.toLowerCase();
      return n.title.toLowerCase().includes(s) || n.content.toLowerCase().includes(s);
    }
    return true;
  });

  const edit = (n: Note | null) => {
    setEditing(n);
    setOpen(true);
  };

  return (
    <>
      <PageHeader
        icon={StickyNote}
        title="Notas"
        subtitle={`${data?.length ?? 0} nota(s)`}
        actions={
          <Button className="hidden md:inline-flex" onClick={() => edit(null)}>
            <Plus className="h-4 w-4" /> Nueva nota
          </Button>
        }
      />
      <Fab onClick={() => edit(null)} label="Nueva nota" />
      <div className="mb-4 space-y-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "todas", label: "Todas" },
            { value: "favoritas", label: "Favoritas" },
            { value: "voz", label: "Con audio" },
            { value: "compartidas", label: "Compartidas" },
          ]}
        />
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="field pl-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar en notas…"
              aria-label="Buscar notas"
            />
          </div>
          <CategorySelect value={category} onChange={setCategory} />
          <input
            type="date"
            className="field"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Filtrar por fecha"
          />
        </div>
      </div>
      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : notes.length === 0 ? (
        <EmptyState
          icon={StickyNote}
          title={data?.length ? "Ninguna nota coincide" : "Todavía no hay notas"}
          text="Podés escribir o grabar notas de voz."
          action={
            <Button size="sm" onClick={() => edit(null)}>
              <Plus className="h-4 w-4" /> Crear nota
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {notes.map((n) => (
            <NoteCard key={n.id} note={n} onEdit={edit} />
          ))}
        </ul>
      )}
      <NoteEditor open={open} onOpenChange={setOpen} note={editing} />
    </>
  );
}
