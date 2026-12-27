export type Optional<Props> = { [Name in keyof Props]?: Props[Name] | undefined };
