import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type Capability = readonly [
  eyebrow: string,
  title: string,
  description: string,
];
type WorkflowStep = readonly [title: string, description: string];

export function PublicHomeCapabilities({
  items,
}: {
  items: readonly Capability[];
}) {
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {items.map(([eyebrow, title, description]) => (
        <li key={title}>
          <Card className="h-full" size="sm">
            <CardHeader>
              <Badge className="mb-1 w-fit" variant="brand">
                {eyebrow}
              </Badge>
              <CardTitle>
                <h3>{title}</h3>
              </CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function PublicHomeSafeguards({ items }: { items: readonly string[] }) {
  return (
    <Card size="sm">
      <CardContent>
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <li
              className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
              key={item}
            >
              <CheckCircleIcon
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-success"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function PublicHomeWorkflow({
  items,
  label,
}: {
  items: readonly WorkflowStep[];
  label: string;
}) {
  return (
    <ol aria-label={label} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([title, description], index) => (
        <li key={title}>
          <Card className="h-full" size="sm">
            <CardHeader>
              <Badge className="mb-1 w-fit font-mono" variant="outline">
                {String(index + 1).padStart(2, '0')}
              </Badge>
              <CardTitle>{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
          </Card>
        </li>
      ))}
    </ol>
  );
}
