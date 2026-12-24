export interface RestartGateChat {
  restored(): Promise<void>;
  settled(sessionId: string): Promise<void>;
}

export interface RestartGateSessions {
  presentersReady(): Promise<void>;
  presenterOf(ownerSessionId: string): { presentIn: string } | null;
}

export interface RestartGate {
  ready: Promise<void>;
  settled(ownerSessionId: string): Promise<void>;
}

export function createRestartGate(deps: {
  loaded: Promise<void>;
  chat: RestartGateChat;
  sessions: RestartGateSessions;
}): RestartGate {
  const { loaded, chat, sessions } = deps;
  return {
    ready: Promise.all([loaded, chat.restored()]).then(() =>
      sessions.presentersReady(),
    ),
    settled: async (ownerSessionId) => {
      const presentingRow = () =>
        sessions.presenterOf(ownerSessionId)?.presentIn ?? ownerSessionId;
      await chat.settled(ownerSessionId);
      let waitedFor = ownerSessionId;
      let row = presentingRow();
      while (row !== waitedFor) {
        await chat.settled(row);
        waitedFor = row;
        row = presentingRow();
      }
    },
  };
}
