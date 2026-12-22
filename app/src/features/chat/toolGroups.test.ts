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
});
