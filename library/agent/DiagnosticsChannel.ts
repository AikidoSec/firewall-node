export declare namespace DiagnosticsChannel {
  export type RequestBlockedEvent =
    | {
        reason: "ip_list";
        mode: "block";
        ip: string;
        list: {
          type: string;
          id: string;
          name?: string;
        };
      }
    | {
        reason: "ip_list";
        mode: "allow";
        ip: string;
      }
    | {
        reason: "bot_list";
        ip?: string;
        userAgent: string;
      }
    | {
        reason: "user_id";
        ip?: string;
        userId: string;
      };
}
