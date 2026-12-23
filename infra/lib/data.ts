import { keyAttributeType, type TableId, tables } from "@gateway/storage";
import { RemovalPolicy } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Construct } from "constructs";

const ATTRIBUTE_TYPES = { S: AttributeType.STRING } as const;

/** The gateway's tables, keyed the way `@gateway/storage` reads them. */
export class Data extends Construct {
  readonly tables: Readonly<Record<TableId, Table>>;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    const type = ATTRIBUTE_TYPES[keyAttributeType];
    const table = (tableId: TableId): Table => {
      const def: { readonly pk: string; readonly sk?: string } =
        tables[tableId];
      return new Table(this, tableId, {
        partitionKey: { name: def.pk, type },
        ...(def.sk === undefined ? {} : { sortKey: { name: def.sk, type } }),
        billingMode: BillingMode.PAY_PER_REQUEST,
        pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
        removalPolicy: RemovalPolicy.DESTROY,
      });
    };
    this.tables = {
      callers: table("callers"),
      connections: table("connections"),
      keys: table("keys"),
      models: table("models"),
      usage: table("usage"),
    };
  }
}
