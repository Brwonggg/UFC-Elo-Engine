## Preview(video demonstration)

- Data collection/storage > data preprocessing > model training and evaluation > model deployment > analysis/presentation of results


The Monte Carlo Simulator — Build It Yourself
This one especially. Monte Carlo is the entire intellectual point of this component. If you don't write the simulation loop yourself you've learned nothing and have nothing to talk about.
The interesting part is how you model uncertainty — fight outcome distributions, how you incorporate ELO ratings as priors, how many simulations give you stable probabilities. These are judgment calls that need to come from you.

The ELO System — Build It Yourself
This is pure algorithm implementation. The math isn't complex but the logic is yours to own.
Expected score formula, K-factor decisions, how you handle draws, how you decay ratings for inactivity, how you weight recent fights vs historical ones — these are design decisions that an interviewer will ask you about directly.
If AI wrote your ELO system you'll get exposed in the first five minutes. "Why did you choose K=32?" and you have no answer. Build this yourself, understand every decision, be able to defend every number.

The Recommendation System — Build the Core Yourself, AI Assists Around It
The core model logic — whether you go collaborative filtering, content-based, or a hybrid — that's your work. The math, the similarity calculations, the training loop, understanding why you picked one approach over another. All you.
AI can help with:

Setting up the data pipeline and cleaning scraped fight data
Writing the Flask/FastAPI layer to serve recommendations
Boilerplate code for the API integration

AI should not write:

The actual recommendation logic
Your feature engineering decisions
The evaluation framework (how you measure if recommendations are actually good)

## Intro 

## Technologies(tech stack used)

## Running The Project(pip install)

Detailed fight stats and fighter profiles (used for fighter styles, the 3D replay and the model) come from
[Greco1899/scrape_ufc_stats](https://github.com/Greco1899/scrape_ufc_stats) (GPL-3.0) and are not committed. Download them into `data/`:

```bash
for f in ufc_fight_stats.csv ufc_fighter_tott.csv ufc_fight_details.csv; do curl -sSfL -o "data/$f" "https://raw.githubusercontent.com/Greco1899/scrape_ufc_stats/main/$f"; done
```

Then run the web page with `python3 web.py` (http://127.0.0.1:8000) and the tests with `python3 -m unittest test_timeline test_styles test_recommender test_web`.
The matchup recommender is explained in [docs/recommender.md](docs/recommender.md).

The 3D fighter model and animation clips in `static/assets/human/` are CC0, from
[Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app) (commit `342da14`). The Barlow fonts are under the Open Font License.

## Features (Flow of project)
use the oldest 80% of fights as the training data, the newest 20% as the validation and the testing will be up to the user input done in the CLI


## Project Structure (How I built it/key files)

## Reasoning Behind Certain Choices (impt)
I used this github repo as the dataset as opposed to the kaggle dataset as there was more per round data which would help to add a new level of granularity to the results as opposed to just basing things off of whether it was a win or a loss now we can have them along a spectrum of dominant, average or razor close win/loss which will help improve accuracy of the model 

### ELO Engine
normal elo rating - It models how much more likely a player is to win based on the difference in ratings
vs
glicko elo - Invented by Mark Glickman, Glicko adds a Rating Deviation (RD) to account for uncertainty. A player who hasn't played in a while will have a higher RD, and their rating will swing more drastically when they return.
decided to just stick with glicko 1 as opposed to using 2 which introduces volatility 

draw = 0.5 while nc = 0.0

decided on taking peak elo instead of current elo because the tendency of most fighters who had a strong tital reign/prime is to continue fighting long past their prime and so the amass long loss streaks because of maybe sunk cost fallacy or they just cant bear to leave the sport 

### Model
not nn because data is structured/tabular so i decided on using logistic regression/decision trees

figher a is normally the winner so i had to implement a random flip between fighter a and b such that the model actually learns the features of what makes a fighter win as opposed to just memorising that a is the winner 

80/20 split is done in chronological order such that future fights arent used to predict past fights 


## Lessons Learnt

## Limitations

## How It Can Be Improved 

(Unit tests)
(Docstrings, type hints, comments)
