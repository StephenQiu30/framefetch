declare namespace FixtureApi {
  type Example = {
    id: string;
    note: string | null;
  };

  type ExampleInput = {
    label: string;
  };

  type getExampleParams = {
    id: string;
    details?: boolean;
  };
}
