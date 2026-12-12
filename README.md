# Claw'd · progresso e cache para o Claude Code

> Projeto de fã, não oficial. Claude, Claude Code e Claw'd são da Anthropic.

Mod para o Claude Code que mostra, acima da caixa de mensagem, um cartão com:

- **Progresso das tarefas** do Claude (ex.: `2/4`), com barra de pixels animada
- **Tempo** da resposta atual (vai contando enquanto o Claude trabalha) e número de ferramentas usadas
- **Agentes**: com subagentes trabalhando, aparece uma multidãozinha de Claw'ds, um para cada agente (até 6, 2 lado a lado em até 3 fileiras, os da frente cobrindo os de trás), com a contagem na frente, ex.: `3×`; com mais de 6, ficam 6 bonequinhos e o número total (`13×`)
- **Segundo plano**: se o Claude deixou algo rodando (comando, subagente, monitor) e disse que avisa quando terminar, o cartão mostra `Esperando: …` e o tempo continua contando até o aviso chegar
- **Cache do prompt**: quente (verde, com os minutos que faltam) ou frio (laranja)
- **Claw'd**, o caranguejinho de pixels do Claude Code (versão de fã): anda e mexe os bracinhos quando o Claude trabalha, comemora quando termina e dorme quando está parado

No app desktop o cartão é desenhado em SVG; no terminal aparece uma versão em texto.

## Como fica

Com lista de tarefas, enquanto o Claude trabalha:

![Claw'd trabalhando: tarefas 2/4](docs/trabalhando.svg)

Sem lista de tarefas (os cubinhos ficam parados e uma luz passa por cima):

![Claw'd trabalhando sem lista](docs/sem_lista.svg)

Com 3 agentes trabalhando ao mesmo tempo:

![3 Claw'ds: 3 agentes](docs/agentes_3.svg)

Com 6 agentes (ou mais: o número mostra o total):

![Multidão de 6 Claw'ds: 6 agentes](docs/agentes_6.svg)

Tudo concluído:

![Claw'd comemorando: tarefas 4/4](docs/concluido.svg)

Parado, com o cache frio:

![Claw'd dormindo, cache frio](docs/parado.svg)

## Instalar

No prompt de uma sessão do Claude Code no terminal:

```
/plugin install progresso-cache --marketplace carlositaloo/clawd-progresso-cache
```

Responda `y` para adicionar o marketplace e escolha o escopo (Enter para o de usuário).

Pelo shell:

```
claude plugin install progresso-cache --marketplace carlositaloo/clawd-progresso-cache
```

No app desktop, onde `/plugin` não roda: clique em **+** ao lado da caixa de mensagem, depois **Plugins**, **Add marketplace** com `carlositaloo/clawd-progresso-cache`, e então **Add plugin**.
