import { Stack, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import type { Construct } from "constructs";
import type { EnvConfig } from "./config";

/**
 * NETWORK: the private network everything else lives in.
 *
 * - A VPC (Virtual Private Cloud) is your own isolated network inside AWS.
 * - It's split into subnets, one per availability zone, so losing a data centre doesn't take
 *   everything down. RDS requires subnets in at least two AZs even for a single-AZ database.
 * - Our subnets are PRIVATE_ISOLATED: no route to or from the internet at all. Nothing in here
 *   can be reached from outside, and nothing in here can call out. That's why there's no NAT
 *   Gateway (it would cost ~US$35/month just to exist); see the architecture doc.
 * - Security groups are per-resource firewalls. The database only accepts Postgres (5432)
 *   connections from things wearing the `lambdaSg` badge.
 *
 * Floci stores all of this but doesn't enforce it on Windows, so locally the isolation is on
 * paper only. It becomes real on the first deploy to AWS.
 */
export class NetworkStack extends Stack {
  readonly vpc: ec2.Vpc;
  readonly lambdaSg: ec2.SecurityGroup;
  readonly dbSg: ec2.SecurityGroup;
  private readonly azs: string[];

  /** Report the AZs from config, so synth never has to ask AWS (no credentials needed). */
  override get availabilityZones(): string[] {
    return this.azs;
  }

  constructor(scope: Construct, id: string, props: StackProps & { config: EnvConfig }) {
    super(scope, id, props);
    this.azs = props.config.availabilityZones;

    this.vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr("10.0.0.0/16"),
      availabilityZones: props.config.availabilityZones,
      natGateways: 0,
      subnetConfiguration: [{ name: "private", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
    });

    this.lambdaSg = new ec2.SecurityGroup(this, "LambdaSg", {
      vpc: this.vpc,
      description: "Lambdas that talk to the database",
      // No internet route exists anyway; outbound is limited to the VPC itself.
      allowAllOutbound: false,
    });
    this.lambdaSg.addEgressRule(ec2.Peer.ipv4(this.vpc.vpcCidrBlock), ec2.Port.tcp(5432), "Postgres inside the VPC");

    this.dbSg = new ec2.SecurityGroup(this, "DbSg", {
      vpc: this.vpc,
      description: "RDS Postgres",
      allowAllOutbound: false,
    });
    this.dbSg.addIngressRule(this.lambdaSg, ec2.Port.tcp(5432), "Postgres from the Lambdas only");
  }
}
