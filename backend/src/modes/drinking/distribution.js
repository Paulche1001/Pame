class Distribution {
  constructor(winners, sips, allowPartners = false) {
    this.winners = winners;
    this.allowPartners = allowPartners;
    this.remaining = sips;
    this.version = 0;
    this.assignments = new Map();
  }

  canGive(id) { return this.winners.some(winner => winner.id === id); }
  recipients(id, players) {
    const others = players.filter(player => !this.canGive(player.id));
    if (others.length || !this.allowPartners) return others;
    return players.filter(player => player.id !== id);
  }

  act(id, { action, version, targetId }, players, hostId) {
    if (!this.remaining || version !== this.version) return;
    if (action === "skip_sips" && (this.canGive(id) || id === hostId)) {
      this.remaining = 0;
      this.skipped = true;
    } else if (action === "give_sip" && this.canGive(id)) {
      const target = this.recipients(id, players).find(player => player.id === targetId);
      if (!target) return;
      const previous = this.assignments.get(targetId)?.count || 0;
      this.assignments.set(targetId, { name: target.name, count: previous + 1 });
      this.remaining--;
    } else return;
    this.version++;
  }

  view(id, players) {
    return {
      winners: this.winners.map(winner => winner.name),
      canGive: this.canGive(id),
      remaining: this.remaining,
      skipped: !!this.skipped,
      version: this.version,
      assignments: [...this.assignments.values()],
      recipients: this.canGive(id) ? this.recipients(id, players).map(({ id, name }) => ({ id, name })) : [],
    };
  }
}

module.exports = Distribution;
