import { Anchor, Container, Stack, Text, Title } from '@mantine/core';

export function meta() {
  return [
    { title: 'Swiftwing' },
    { name: 'description', content: 'Open source lead enrichment with provider waterfalls.' },
  ];
}

export default function Home() {
  return (
    <Container component="main" size="sm" py="xl">
      <Stack align="flex-start">
        <Title order={1}>Swiftwing</Title>
        <Text c="dimmed">Open source lead enrichment with provider waterfalls.</Text>
        <Anchor href="https://github.com/mahmoudilyan/swift-wing" underline="always">
          View the source code
        </Anchor>
      </Stack>
    </Container>
  );
}
