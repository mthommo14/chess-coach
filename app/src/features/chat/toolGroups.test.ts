import type { AssistantPart } from './chatReducer';
import { groupReplyParts, toolGroupSummary, type ToolPart } from './toolGroups';

const tool = (id: string, name: string, status: ToolPart['status'] = 'ok'): ToolPart => ({
  kind: 'tool',
  id,
  toolId: id,
  name,
  label: 'Querying your data',
  status,
  summary: '2 rows',
});

describe('tool groups', () => {
  it('folds a run of tool calls into one block and keeps text and cards apart', () => {
    const parts: AssistantPart[] = [
      tool('t1', 'get_profile'),
      tool('t2', 'query_data'),
      { kind: 'text', id: 'x1', text: 'Here.' },
      tool('t3', 'create_puzzle_set'),
    ];
    const blocks = groupReplyParts(parts);
    expect(blocks.map((block) => block.kind)).toEqual(['tools', 'text', 'tools']);
    expect(blocks[0]!.kind === 'tools' && blocks[0]!.parts.map((part) => part.id)).toEqual(['t1', 't2']);
  });

  it('says what a finished run did in plain words, once per kind of step', () => {
    const run = [tool('a', 'get_profile'), tool('b', 'query_data'), tool('c', 'query_data'), tool('d', 'create_puzzle_set')];
    expect(toolGroupSummary(run)).toBe('Read your profile, checked your stats and made a puzzle set');
    expect(toolGroupSummary([tool('e', 'analyse_position')])).toBe('Asked Stockfish');
    expect(toolGroupSummary([{ ...tool('f', 'something_new'), label: 'Doing a new thing' }])).toBe('Doing a new thing');
  });

  it('leaves a step that failed on the way out of the summary', () => {
    const run = [tool('a', 'draft_opening_lesson'), tool('b', 'create_opening_lesson', 'failed'), tool('c', 'create_opening_lesson')];
    expect(toolGroupSummary(run)).toBe('Drafted the lesson and made the lesson');
    expect(toolGroupSummary([tool('d', 'create_opening_lesson', 'failed')])).toBe('One step did not work');
  });
});
