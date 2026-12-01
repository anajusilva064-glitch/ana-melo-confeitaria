'use client';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useStore } from '@/context/StoreContext';
import { ProductionTask } from '@/types';
import {
  SquareCheck,
  Square,
  Plus,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Trash2,
  Pencil,
  ArrowRight,
  ClipboardPaste,
  X,
  Sparkles,
  CheckCircle2,
  CalendarDays,
  ListFilter,
} from 'lucide-react';

const PRESET_GROUPS = [
  'Massas',
  'Recheios',
  'Massas Bolo',
  'Enrolar',
  'Decoração',
  'Montagem',
  'Compras',
];

const WEEKDAY_NAMES = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

const KNOWN_SECTION_KEYWORDS = [
  'massas',
  'massa',
  'recheios',
  'recheio',
  'massas bolo',
  'massa bolo',
  'massas de bolo',
  'massa de bolo',
  'bolos',
  'bolo',
  'enrolar',
  'decoracao',
  'montagem',
  'coberturas',
  'cobertura',
  'compras',
  'embalagens',
  'doces',
  'brigadeiros',
  'entregas',
  'entrega',
  'finalizacao',
  'preparo',
  'caldas',
  'outros',
  'geral',
];

function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function getMondayOfWeek(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const day = copy.getDay(); // 0 = Dom, 1 = Seg, ...
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(dateStr: string, days: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + days);
  return toLocalDateStr(dt);
}

function formatDayMonth(dateStr: string): string {
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

type ParsedBulkTask = {
  date: string;
  group: string;
  title: string;
};

function parseWhatsAppList(
  rawText: string,
  weekDates: string[],
  fallbackDate: string
): ParsedBulkTask[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const baseYear = parseLocalDate(weekDates[0]).getFullYear();
  const baseMonth = parseLocalDate(weekDates[0]).getMonth() + 1;

  // Mapa de nomes de dias da semana para as datas da semana atual (Seg=0 .. Dom=6)
  const weekdayMap: Record<string, string> = {
    segunda: weekDates[0],
    seg: weekDates[0],
    terca: weekDates[1],
    ter: weekDates[1],
    quarta: weekDates[2],
    qua: weekDates[2],
    quinta: weekDates[3],
    qui: weekDates[3],
    sexta: weekDates[4],
    sex: weekDates[4],
    sabado: weekDates[5],
    sab: weekDates[5],
    domingo: weekDates[6],
    dom: weekDates[6],
  };

  let currentDate = fallbackDate;
  let currentGroup = '';
  const results: ParsedBulkTask[] = [];

  for (const rawLine of lines) {
    // Remove marcadores comuns de lista ou emojis de checkbox no início
    const cleanedLine = rawLine
      .replace(/^[\-\*\•\u25AB\u25AA\u2B1C\u2705\u2611\u2610]+\s*/, '')
      .replace(/^\*+|\*+$/g, '')
      .replace(/^_+|_+$/g, '')
      .trim();

    if (!cleanedLine) continue;

    const norm = normalizeText(cleanedLine);

    // 1. Verifica se é um cabeçalho de dia (ex: "Segunda Feira - 30/11", "Terca - 01/12", "30/11")
    const dateMatch = cleanedLine.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    const weekdayPrefixMatch = norm.match(
      /^(segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab|domingo|dom)(?:\s*-?\s*feira)?(?:\s*[-–—:,]|\s+\d|$)/
    );

    if (dateMatch && (weekdayPrefixMatch || cleanedLine.length <= 28)) {
      const day = parseInt(dateMatch[1], 10);
      const month = parseInt(dateMatch[2], 10);
      let year = baseYear;
      if (dateMatch[3]) {
        const parsedYear = parseInt(dateMatch[3], 10);
        year = parsedYear < 100 ? 2000 + parsedYear : parsedYear;
      } else if (baseMonth === 12 && month === 1) {
        year = baseYear + 1;
      } else if (baseMonth === 1 && month === 12) {
        year = baseYear - 1;
      }

      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        currentDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        currentGroup = '';
        continue;
      }
    }

    if (weekdayPrefixMatch && cleanedLine.length <= 22 && !/\d/.test(cleanedLine)) {
      const matchedDay = weekdayMap[weekdayPrefixMatch[1]];
      if (matchedDay) {
        currentDate = matchedDay;
        currentGroup = '';
        continue;
      }
    }

    // 2. Verifica se é um cabeçalho de seção/categoria (ex: "Massas", "Recheios", "Massas Bolo", "Decoração:")
    const withoutColon = cleanedLine.replace(/:+$/, '').trim();
    const normSection = normalizeText(withoutColon);
    const startsWithDigit = /^\d/.test(cleanedLine);

    if (
      !startsWithDigit &&
      (cleanedLine.endsWith(':') ||
        KNOWN_SECTION_KEYWORDS.includes(normSection) ||
        (cleanedLine === cleanedLine.toUpperCase() &&
          /[A-ZÀ-Ú]/.test(cleanedLine) &&
          !/\d/.test(cleanedLine) &&
          cleanedLine.length <= 24))
    ) {
      currentGroup = withoutColon;
      continue;
    }

    // 3. Caso contrário, é uma tarefa!
    results.push({
      date: currentDate,
      group: currentGroup,
      title: cleanedLine,
    });
  }

  return results;
}

export default function WeeklyProductionTodo() {
  const {
    productionTasks,
    addProductionTask,
    addProductionTasksBulk,
    toggleProductionTask,
    updateProductionTask,
    deleteProductionTask,
    clearCompletedProductionTasks,
  } = useStore();

  const [todayStr, setTodayStr] = useState<string>('2026-12-01');
  const [weekStartStr, setWeekStartStr] = useState<string>('2026-11-30');

  useEffect(() => {
    const now = new Date();
    const localToday = toLocalDateStr(now);
    const monday = toLocalDateStr(getMondayOfWeek(now));
    setTodayStr(localToday);
    setWeekStartStr(monday);
  }, []);

  // Filtros de visualização
  const [filterMode, setFilterMode] = useState<'all' | 'with_tasks' | 'pending'>('all');

  // Adição rápida inline por dia
  const [addingDate, setAddingDate] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState<string>('');
  const [newTaskGroup, setNewTaskGroup] = useState<string>('');
  const [customGroupInput, setCustomGroupInput] = useState<string>('');
  const [showCustomGroup, setShowCustomGroup] = useState<boolean>(false);
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  // Edição inline de tarefa
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editGroup, setEditGroup] = useState<string>('');

  // Modal de Colar do WhatsApp / Adição em lote
  const [isPasteModalOpen, setIsPasteModalOpen] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');

  // Feedback de cópia para WhatsApp
  const [copiedWhatsApp, setCopiedWhatsApp] = useState<boolean>(false);

  // Datas da semana exibida (Segunda a Domingo)
  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDays(weekStartStr, i);
      const dt = parseLocalDate(dateStr);
      return {
        dateStr,
        weekdayName: WEEKDAY_NAMES[dt.getDay()],
        shortDate: formatDayMonth(dateStr),
        isToday: dateStr === todayStr,
      };
    });
  }, [weekStartStr, todayStr]);

  const weekDateStrings = useMemo(() => weekDays.map((d) => d.dateStr), [weekDays]);

  // Todas as seções disponíveis (presets + personalizadas já criadas)
  const availableGroups = useMemo(() => {
    const set = new Set<string>(PRESET_GROUPS);
    productionTasks.forEach((t) => {
      if (t.group && t.group.trim()) {
        set.add(t.group.trim());
      }
    });
    return Array.from(set);
  }, [productionTasks]);

  // Tarefas da semana exibida
  const weekTasks = useMemo(() => {
    const dateSet = new Set(weekDateStrings);
    return productionTasks.filter((t) => dateSet.has(t.date));
  }, [productionTasks, weekDateStrings]);

  const totalWeekTasks = weekTasks.length;
  const completedWeekTasks = weekTasks.filter((t) => t.completed).length;
  const progressPercent =
    totalWeekTasks > 0 ? Math.round((completedWeekTasks / totalWeekTasks) * 100) : 0;

  // Dias visíveis conforme filtro
  const visibleDays = useMemo(() => {
    if (filterMode === 'all') return weekDays;
    return weekDays.filter((day) => {
      const dayTasks = weekTasks.filter((t) => t.date === day.dateStr);
      if (filterMode === 'with_tasks') return dayTasks.length > 0 || day.dateStr === addingDate;
      if (filterMode === 'pending') {
        return dayTasks.some((t) => !t.completed) || day.dateStr === addingDate;
      }
      return true;
    });
  }, [weekDays, weekTasks, filterMode, addingDate]);

  // Preview do parser de WhatsApp
  const parsedPreview = useMemo(() => {
    if (!pasteText.trim()) return [];
    const fallback = weekDateStrings.includes(todayStr) ? todayStr : weekDateStrings[0];
    return parseWhatsAppList(pasteText, weekDateStrings, fallback);
  }, [pasteText, weekDateStrings, todayStr]);

  // Navegação de semana
  const handlePrevWeek = () => setWeekStartStr((prev) => addDays(prev, -7));
  const handleNextWeek = () => setWeekStartStr((prev) => addDays(prev, 7));
  const handleGoCurrentWeek = () => {
    const now = new Date();
    setWeekStartStr(toLocalDateStr(getMondayOfWeek(now)));
  };

  const openQuickAdd = (dateStr: string) => {
    setAddingDate(dateStr);
    setNewTaskTitle('');
    setShowCustomGroup(false);
    setCustomGroupInput('');
    // Pré-seleciona o último grupo usado naquele dia, se houver
    const dayTasks = productionTasks.filter((t) => t.date === dateStr);
    if (dayTasks.length > 0) {
      setNewTaskGroup(dayTasks[dayTasks.length - 1].group || '');
    } else {
      setNewTaskGroup('');
    }
    setTimeout(() => quickInputRef.current?.focus(), 40);
  };

  const handleQuickAddSubmit = (e: React.FormEvent, dateStr: string) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;

    const finalGroup = showCustomGroup ? customGroupInput.trim() : newTaskGroup;
    addProductionTask({
      date: dateStr,
      group: finalGroup,
      title,
    });

    if (showCustomGroup && customGroupInput.trim()) {
      setNewTaskGroup(customGroupInput.trim());
      setShowCustomGroup(false);
      setCustomGroupInput('');
    }

    setNewTaskTitle('');
    quickInputRef.current?.focus();
  };

  const startEditing = (task: ProductionTask) => {
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    setEditGroup(task.group || '');
  };

  const saveEdit = (id: string) => {
    if (editTitle.trim()) {
      updateProductionTask(id, {
        title: editTitle.trim(),
        group: editGroup.trim(),
      });
    }
    setEditingTaskId(null);
  };

  const handleMoveToNextDay = (task: ProductionTask) => {
    const nextDate = addDays(task.date, 1);
    updateProductionTask(task.id, { date: nextDate });
  };

  const handleImportWhatsApp = () => {
    if (parsedPreview.length === 0) return;
    addProductionTasksBulk(parsedPreview);
    // Se as tarefas importadas estiverem em outra semana, ajusta a visualização para a semana da primeira tarefa
    const firstDate = parsedPreview[0].date;
    if (!weekDateStrings.includes(firstDate)) {
      setWeekStartStr(toLocalDateStr(getMondayOfWeek(parseLocalDate(firstDate))));
    }
    setPasteText('');
    setIsPasteModalOpen(false);
  };

  const handleCopyForWhatsApp = async () => {
    const blocks: string[] = [];

    for (const day of weekDays) {
      const dayTasks = weekTasks.filter((t) => t.date === day.dateStr);
      if (dayTasks.length === 0) continue;

      const lines: string[] = [`*${day.weekdayName} - ${day.shortDate}*`];

      // Agrupa preservando a ordem em que cada seção aparece no dia
      const sections: { groupName: string; items: ProductionTask[] }[] = [];
      for (const task of dayTasks) {
        const g = task.group?.trim() || '';
        let sec = sections.find((s) => s.groupName === g);
        if (!sec) {
          sec = { groupName: g, items: [] };
          sections.push(sec);
        }
        sec.items.push(task);
      }

      for (const sec of sections) {
        if (sec.groupName) {
          lines.push(`_${sec.groupName}_`);
        }
        for (const item of sec.items) {
          lines.push(`${item.completed ? '✅' : '▫️'} ${item.title}`);
        }
      }

      blocks.push(lines.join('\n'));
    }

    const finalText =
      blocks.length > 0
        ? blocks.join('\n\n')
        : `Produção da semana (${weekDays[0].shortDate} a ${weekDays[6].shortDate}): sem tarefas cadastradas.`;

    try {
      await navigator.clipboard.writeText(finalText);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2500);
    } catch {
      alert('Não foi possível copiar automaticamente. Tente novamente.');
    }
  };

  // Agrupa tarefas de um dia preservando a ordem das seções
  const groupTasksForDay = (tasks: ProductionTask[]) => {
    const groups: { name: string; items: ProductionTask[] }[] = [];
    for (const task of tasks) {
      if (filterMode === 'pending' && task.completed) continue;
      const g = task.group?.trim() || '';
      let existing = groups.find((x) => x.name === g);
      if (!existing) {
        existing = { name: g, items: [] };
        groups.push(existing);
      }
      existing.items.push(task);
    }
    return groups;
  };

  const currentWeekMondayStr = toLocalDateStr(getMondayOfWeek(parseLocalDate(todayStr)));
  const isCurrentWeek = weekStartStr === currentWeekMondayStr;

  return (
    <section className="rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs overflow-hidden">
      {/* Cabeçalho do To-Do Semanal */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-[#FAF7F3] via-white to-[#FAF7F3] border-b border-[#E8D5C4] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-[#3D1F0D] text-[#C69255] flex items-center justify-center shadow-2xs">
                <SquareCheck className="w-4 h-4" />
              </div>
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#3D1F0D]">
                To-Do Semanal de Produção
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F3E8DC] text-[#7A5A43] border border-[#E2CEB8]">
                Separado do Calendário
              </span>
            </div>
            <p className="text-xs text-[#7A5A43]">
              Organize massas, recheios e preparos dia a dia — do mesmo jeito que você anota no WhatsApp, com checklist em tempo real.
            </p>
          </div>

          {/* Ações Principais */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPasteModalOpen(true)}
              className="px-3 py-2 rounded-xl bg-[#FAF7F3] hover:bg-[#F3E8DC] text-[#3D1F0D] border border-[#D5BFA8] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Cole uma lista pronta do WhatsApp para criar as tarefas automaticamente"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#C69255]" />
              <span>Colar do WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleCopyForWhatsApp}
              className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Copia a semana formatada para enviar no WhatsApp"
            >
              {copiedWhatsApp ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copiar p/ WhatsApp</span>
                </>
              )}
            </button>

            {completedWeekTasks > 0 && (
              <button
                type="button"
                onClick={() => clearCompletedProductionTasks(weekDateStrings)}
                className="px-3 py-2 rounded-xl bg-white hover:bg-rose-50 text-stone-500 hover:text-rose-700 border border-stone-200 hover:border-rose-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Remover tarefas já concluídas desta semana"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpar feitas ({completedWeekTasks})</span>
              </button>
            )}
          </div>
        </div>

        {/* Barra de Navegação da Semana + Progresso + Filtros */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          {/* Navegador Semanal */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center rounded-xl border border-[#D5BFA8] bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={handlePrevWeek}
                className="p-1.5 rounded-lg text-[#5A3821] hover:bg-[#FAF7F3] transition-colors cursor-pointer"
                title="Semana anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-3 py-1 flex items-center gap-1.5 text-xs font-bold text-[#3D1F0D]">
                <CalendarDays className="w-3.5 h-3.5 text-[#C69255]" />
                <span>
                  {weekDays[0].shortDate} a {weekDays[6].shortDate}
                </span>
              </div>
              <button
                type="button"
                onClick={handleNextWeek}
                className="p-1.5 rounded-lg text-[#5A3821] hover:bg-[#FAF7F3] transition-colors cursor-pointer"
                title="Próxima semana"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {!isCurrentWeek && (
              <button
                type="button"
                onClick={handleGoCurrentWeek}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#3D1F0D] text-[#F5E6D3] hover:bg-[#5A3821] transition-colors cursor-pointer"
              >
                Voltar p/ esta semana
              </button>
            )}
          </div>

          {/* Progresso da Semana */}
          <div className="flex items-center gap-3 flex-1 md:max-w-xs">
            <div className="flex-1 h-2 rounded-full bg-[#EFE5DA] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#C69255] to-emerald-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="text-xs font-bold text-[#3D1F0D] whitespace-nowrap">
              {completedWeekTasks}/{totalWeekTasks} feitas
            </span>
          </div>

          {/* Filtros */}
          <div className="inline-flex items-center gap-1 bg-[#F3ECE4] p-1 rounded-xl self-start md:self-auto">
            <ListFilter className="w-3.5 h-3.5 text-[#7A5A43] ml-1.5 mr-0.5 hidden sm:block" />
            {(
              [
                { id: 'all', label: 'Seg–Dom' },
                { id: 'with_tasks', label: 'Com tarefas' },
                { id: 'pending', label: 'Pendentes' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  filterMode === opt.id
                    ? 'bg-white text-[#3D1F0D] shadow-2xs'
                    : 'text-[#7A5A43] hover:text-[#3D1F0D]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Grade dos Dias da Semana */}
      <div className="p-5 sm:p-6 bg-[#FCFAF8]">
        {visibleDays.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-[#3D1F0D]">
              {filterMode === 'pending'
                ? 'Tudo concluído nesta semana! 🎉'
                : 'Nenhuma tarefa cadastrada nesta semana ainda.'}
            </p>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className="text-xs font-semibold text-[#C69255] hover:underline cursor-pointer"
            >
              Ver todos os dias da semana para adicionar
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {visibleDays.map((day) => {
              const allDayTasks = weekTasks.filter((t) => t.date === day.dateStr);
              const doneCount = allDayTasks.filter((t) => t.completed).length;
              const isAllDone = allDayTasks.length > 0 && doneCount === allDayTasks.length;
              const grouped = groupTasksForDay(allDayTasks);
              const isAddingHere = addingDate === day.dateStr;

              return (
                <div
                  key={day.dateStr}
                  className={`rounded-2xl border flex flex-col justify-between transition-all ${
                    day.isToday
                      ? 'bg-white border-[#C69255] ring-1 ring-[#C69255]/25 shadow-xs'
                      : isAllDone
                      ? 'bg-emerald-50/30 border-emerald-200/80'
                      : 'bg-white border-[#E8D5C4]/90 hover:border-[#D5BFA8]'
                  }`}
                >
                  <div>
                    {/* Cabeçalho do Dia */}
                    <div
                      className={`px-4 py-3 border-b flex items-center justify-between gap-2 rounded-t-2xl ${
                        day.isToday
                          ? 'bg-[#FAF3E8] border-[#EAD5B8]'
                          : isAllDone
                          ? 'bg-emerald-50/60 border-emerald-100'
                          : 'bg-[#FAF7F3] border-[#EFE5DA]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-sm font-bold text-[#3D1F0D] truncate">
                          {day.weekdayName}
                        </h3>
                        <span className="text-xs font-semibold text-[#8A6B52]">
                          {day.shortDate}
                        </span>
                        {day.isToday && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#C69255] text-white uppercase tracking-wide">
                            Hoje
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {allDayTasks.length > 0 && (
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              isAllDone
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-white text-[#7A5A43] border border-[#E5D5C3]'
                            }`}
                          >
                            {doneCount}/{allDayTasks.length}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            isAddingHere ? setAddingDate(null) : openQuickAdd(day.dateStr)
                          }
                          className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                            isAddingHere
                              ? 'bg-[#3D1F0D] text-white'
                              : 'bg-white hover:bg-[#3D1F0D] text-[#3D1F0D] hover:text-white border border-[#DEC9B4]'
                          }`}
                          title={`Adicionar tarefa em ${day.weekdayName}`}
                        >
                          {isAddingHere ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Lista de Tarefas Agrupadas por Seção */}
                    <div className="p-3.5 space-y-3">
                      {grouped.length === 0 && !isAddingHere ? (
                        <button
                          type="button"
                          onClick={() => openQuickAdd(day.dateStr)}
                          className="w-full py-5 px-3 rounded-xl border border-dashed border-[#DFCBB6] hover:border-[#C69255] hover:bg-[#FAF7F3] text-xs text-[#9B7E65] hover:text-[#3D1F0D] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Adicionar produção para {day.weekdayName.split('-')[0]}</span>
                        </button>
                      ) : (
                        grouped.map((section, idx) => (
                          <div key={`${day.dateStr}-${section.name || 'geral'}-${idx}`} className="space-y-1.5">
                            {section.name && (
                              <div className="flex items-center gap-2 pt-0.5">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9A6B32] bg-[#FAF0E2] border border-[#EED9BD] px-2 py-0.5 rounded-md">
                                  {section.name}
                                </span>
                                <div className="h-px flex-1 bg-[#F0E6DA]" />
                              </div>
                            )}

                            <ul className="space-y-1">
                              {section.items.map((task) => {
                                const isEditing = editingTaskId === task.id;

                                if (isEditing) {
                                  return (
                                    <li
                                      key={task.id}
                                      className="p-2 rounded-xl bg-[#FAF7F3] border border-[#C69255] space-y-2"
                                    >
                                      <input
                                        type="text"
                                        value={editGroup}
                                        onChange={(e) => setEditGroup(e.target.value)}
                                        placeholder="Seção (ex: Massas, Recheios... opcional)"
                                        className="w-full px-2.5 py-1 rounded-lg bg-white border border-[#DFCBB6] text-[11px] text-[#3D1F0D] focus:outline-none focus:border-[#C69255]"
                                      />
                                      <input
                                        type="text"
                                        value={editTitle}
                                        onChange={(e) => setEditTitle(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') saveEdit(task.id);
                                          if (e.key === 'Escape') setEditingTaskId(null);
                                        }}
                                        autoFocus
                                        className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#DFCBB6] text-xs font-medium text-[#3D1F0D] focus:outline-none focus:border-[#C69255]"
                                      />
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setEditingTaskId(null)}
                                          className="px-2 py-1 rounded-md text-[11px] font-medium text-stone-500 hover:bg-stone-200/60 cursor-pointer"
                                        >
                                          Cancelar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => saveEdit(task.id)}
                                          className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#3D1F0D] text-white hover:bg-[#5A3821] cursor-pointer"
                                        >
                                          Salvar
                                        </button>
                                      </div>
                                    </li>
                                  );
                                }

                                return (
                                  <li
                                    key={task.id}
                                    className={`group flex items-start justify-between gap-2 px-2 py-1.5 rounded-xl transition-colors ${
                                      task.completed
                                        ? 'bg-emerald-50/50 text-stone-400'
                                        : 'hover:bg-[#FAF7F3] text-[#3D1F0D]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleProductionTask(task.id)}
                                      className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                                    >
                                      {task.completed ? (
                                        <SquareCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                      ) : (
                                        <Square className="w-4 h-4 text-[#C69255] shrink-0 mt-0.5" />
                                      )}
                                      <span
                                        className={`text-xs sm:text-[13px] leading-snug break-words ${
                                          task.completed
                                            ? 'line-through text-stone-400'
                                            : 'font-medium text-[#3D1F0D]'
                                        }`}
                                      >
                                        {task.title}
                                      </span>
                                    </button>

                                    {/* Ações rápidas do item */}
                                    <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => startEditing(task)}
                                        className="p-1 rounded-md text-stone-400 hover:text-[#3D1F0D] hover:bg-[#EFE5DA] cursor-pointer"
                                        title="Editar tarefa"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleMoveToNextDay(task)}
                                        className="p-1 rounded-md text-stone-400 hover:text-[#C69255] hover:bg-[#FAF0E2] cursor-pointer"
                                        title="Mover para o dia seguinte"
                                      >
                                        <ArrowRight className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deleteProductionTask(task.id)}
                                        className="p-1 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                        title="Excluir tarefa"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ))
                      )}

                      {/* Formulário Inline de Adição Rápida */}
                      {isAddingHere && (
                        <form
                          onSubmit={(e) => handleQuickAddSubmit(e, day.dateStr)}
                          className="p-3 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] space-y-2.5"
                        >
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#7A5A43] block">
                              Seção / Tipo (opcional)
                            </span>
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewTaskGroup('');
                                  setShowCustomGroup(false);
                                }}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                                  !showCustomGroup && newTaskGroup === ''
                                    ? 'bg-[#3D1F0D] text-white'
                                    : 'bg-white text-[#7A5A43] border border-[#E2D2C0] hover:border-[#C69255]'
                                }`}
                              >
                                Geral
                              </button>
                              {availableGroups.map((g) => (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => {
                                    setNewTaskGroup(g);
                                    setShowCustomGroup(false);
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                                    !showCustomGroup && newTaskGroup === g
                                      ? 'bg-[#C69255] text-white'
                                      : 'bg-white text-[#7A5A43] border border-[#E2D2C0] hover:border-[#C69255]'
                                  }`}
                                >
                                  {g}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setShowCustomGroup((v) => !v)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                                  showCustomGroup
                                    ? 'bg-[#3D1F0D] text-white'
                                    : 'bg-white text-[#9A6B32] border border-dashed border-[#C69255]'
                                }`}
                              >
                                + Outra
                              </button>
                            </div>

                            {showCustomGroup && (
                              <input
                                type="text"
                                value={customGroupInput}
                                onChange={(e) => setCustomGroupInput(e.target.value)}
                                placeholder="Nome da seção (ex: Forminhas, Cobertura)"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#D5BFA8] text-xs text-[#3D1F0D] focus:outline-none focus:border-[#C69255]"
                              />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <input
                              ref={quickInputRef}
                              type="text"
                              value={newTaskTitle}
                              onChange={(e) => setNewTaskTitle(e.target.value)}
                              placeholder="Ex: 6 ninho, 2 beijinhos..."
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-[#D5BFA8] text-xs text-[#3D1F0D] focus:outline-none focus:border-[#C69255]"
                            />
                            <button
                              type="submit"
                              className="px-3 py-1.5 rounded-lg bg-[#3D1F0D] hover:bg-[#5A3821] text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                            >
                              Adicionar
                            </button>
                          </div>
                          <p className="text-[10px] text-[#8A6B52]">
                            Dica: pressione <kbd className="px-1 py-0.5 rounded bg-white border border-[#DFCBB6] text-[9px]">Enter</kbd> para ir adicionando vários itens seguidos.
                          </p>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Colar Lista do WhatsApp / Adição em Lote */}
      {isPasteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E8D5C4] shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 bg-[#FAF7F3] border-b border-[#E8D5C4] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#3D1F0D] text-[#C69255] flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif text-base font-bold text-[#3D1F0D]">
                    Colar Lista do WhatsApp
                  </h3>
                  <p className="text-[11px] text-[#7A5A43]">
                    Cole a mensagem com os dias e itens — o sistema separa tudo automaticamente!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className="p-1.5 rounded-lg text-[#7A5A43] hover:bg-[#EFE5DA] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#3D1F0D] mb-1.5">
                  Cole o texto aqui:
                </label>
                <textarea
                  rows={8}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={`Exemplo:\nSegunda Feira - 30/11\nMassas\n6 ninho\n6 brigadeiro\nRecheios\n2 brigadeiros\n\nTerça - 01/12\n6 ninho\n2 paçoca`}
                  className="w-full p-3 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] text-xs font-mono text-[#3D1F0D] focus:outline-none focus:border-[#C69255] resize-y"
                />
              </div>

              {/* Preview do que foi reconhecido */}
              {parsedPreview.length > 0 && (
                <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-800">
                      Prévia: {parsedPreview.length} tarefa(s) identificada(s)
                    </span>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                    {parsedPreview.map((item, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 text-[11px] text-stone-700 bg-white/80 px-2.5 py-1 rounded-lg border border-emerald-100"
                      >
                        <span className="font-bold text-[#3D1F0D] shrink-0">
                          {formatDayMonth(item.date)}
                        </span>
                        {item.group && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FAF0E2] text-[#9A6B32] font-semibold text-[10px] shrink-0">
                            {item.group}
                          </span>
                        )}
                        <span className="truncate">{item.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-[#FAF7F3] border-t border-[#E8D5C4] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#7A5A43] hover:bg-[#EFE5DA] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={parsedPreview.length === 0}
                onClick={handleImportWhatsApp}
                className="px-4 py-2 rounded-xl bg-[#3D1F0D] hover:bg-[#5A3821] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Adicionar {parsedPreview.length > 0 ? `${parsedPreview.length} Tarefa(s)` : 'Tarefas'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
