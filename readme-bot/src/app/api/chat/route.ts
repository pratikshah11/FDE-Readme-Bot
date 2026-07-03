import { openai } from '@ai-sdk/openai';
import { streamText, convertToModelMessages, isStepCount, type UIMessage } from 'ai';
import { createTools } from '@/lib/tools';
import { FDE_SYSTEM_PROMPT } from '@/lib/system-prompt';

// Decision: Using v7 API surface throughout:
//   - convertToModelMessages() to convert UIMessage[] → model messages
//   - isStepCount(10) instead of deprecated maxSteps
//   - instructions instead of system (v7-canonical)
//   - result.toUIMessageStreamResponse() instead of toDataStreamResponse()

export const maxDuration = 120; // Allow long tool-calling loops (workflow analysis takes time)

function stripProviderMetadata(messages: UIMessage[]): UIMessage[] {
  return messages.map((message: any) => {
    const { providerMetadata: _messageProviderMetadata, ...restMessage } = message;
    return {
      ...restMessage,
      parts: (message.parts ?? []).map((part: any) => {
        const { providerMetadata: _partProviderMetadata, ...restPart } = part;
        return restPart;
      }),
    };
  }) as UIMessage[];
}

export async function POST(req: Request) {
  const body = await req.json();
  const messages: UIMessage[] = body.messages ?? [];
  const workspaceRoot: string = body.workspaceRoot ?? '';
  const mode: 'readme' | 'chat' = body.mode ?? 'chat';

  // Validate workspace root is provided
  if (!workspaceRoot) {
    return new Response(JSON.stringify({ error: 'workspaceRoot is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const lastMessage = messages[messages.length - 1];
  // We check if it's the exact string or if it contains the text from our parts
  const isReadmeRequest = 
    lastMessage?.parts && lastMessage.parts.some((p: any) => p.type === 'text' && p.text === 'Generate Workflow README');

  const modeInstructions = isReadmeRequest
    ? `\n\n## Current Task\nThe user has requested a full Workflow README. Begin with:\n1. listFiles to survey the workspace\n2. inspectWorkflowDefinition to find the main workflow\n3. findWorkflowScreens to identify human review points\n4. inspectBusinessRules to find encoded logic\n5. Use readFile and searchFiles as needed for detail\n6. Deliver the complete 14-section README (with the Mermaid diagram) by calling the \`draftReadme\` tool with the FULL content. DO NOT print the README into the chat.\n7. After calling \`draftReadme\`, reply with only a short summary (section/rule/review-point/integration counts and anything notable).\n8. Only call \`saveReadme\` if the user explicitly asks to save the draft to disk.\n\n## Marker Syntax (inside the draftReadme content)\n- Source-backed claim: \`[src: relative/path.ext:LINE]\` (\`:LINE\` optional) immediately after the claim.\n- Inferred claim: \`[inferred]\` immediately after the claim.\n- Open question: a \`> **Open question** — …\` Markdown blockquote.\n\n## Mermaid Formatting Rules\nWhen generating the Mermaid workflow diagram (inside the draftReadme content), ALWAYS wrap node text in double quotes (e.g., \`A["My Node (info)"]\`). Do not use bare parentheses or brackets inside node labels, as this causes syntax errors in the markdown preview.`
    : '';

  const instructions = `${FDE_SYSTEM_PROMPT}\n\n## Workspace\nThe selected workflow workspace is located at: ${workspaceRoot}\n\nAll file paths you use with tools should be relative to this workspace root.${modeInstructions}`;

  const tools = createTools(workspaceRoot);

  const result = streamText({
    // Use Chat Completions explicitly. The default OpenAI provider path uses
    // Responses API item references, which fail for Zero Data Retention orgs.
    model: openai.chat('gpt-4o'),
    instructions,
    messages: await convertToModelMessages(stripProviderMetadata(messages)),
    tools,
    // Decision: stopWhen: isStepCount(15) chosen over isStepCount(10) for README mode
    // because full analysis (list → inspect → read multiple files → generate) can take 12+ steps
    stopWhen: isStepCount(15),
    onToolExecutionStart({ toolCall }) {
      // Logged server-side; tool invocations surface to client via message.parts
      console.log(`[Tool] Starting: ${toolCall.toolName}`);
    },
    onToolExecutionEnd({ toolCall }) {
      console.log(`[Tool] Completed: ${toolCall.toolName}`);
    },
  });

  // v7 pattern: toUIMessageStreamResponse() (not toDataStreamResponse())
  return result.toUIMessageStreamResponse();
}
